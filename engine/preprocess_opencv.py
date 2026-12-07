import sys
import json
import os
import cv2
import numpy as np
from centerline_tracer import trace_mask_to_single_strokes, trace_contours_to_single_strokes


def remove_small_components(binary_lines: np.ndarray, min_area: int) -> np.ndarray:
    """Remove isolated noise specks from a binary foreground mask (255 = line, 0 = bg)."""
    if min_area <= 1:
        return binary_lines
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(binary_lines, connectivity=8)
    cleaned = np.zeros_like(binary_lines)
    for i in range(1, num_labels):
        area = stats[i, cv2.CC_STAT_AREA]
        if area >= min_area:
            cleaned[labels == i] = 255
    return cleaned


def refine_mask_corners_and_smooth(mask: np.ndarray, smoothing: str, corner_style: str, preserve_lineart: bool = False, upscaled_input: bool = False) -> np.ndarray:
    """Supersample and smooth binary mask contours according to smoothing & corner_style without distorting slots/corners."""
    h, w = mask.shape[:2]
    max_side = max(h, w)
    fg_probe = (mask >= 127).astype(np.uint8)
    thin_px_1x = np.zeros((h, w), dtype=np.uint8)
    if np.any(fg_probe > 0):
        # Identify narrow strokes (outside 5x5 eroded solid interiors) so same-layer solid fills never trigger
        # heavy median/Gaussian attenuation on thin sibling outlines.
        solid_5x = cv2.erode(fg_probe, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1)
        near_solid_mask = cv2.dilate(solid_5x, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1) > 0
        thin_px_1x = ((fg_probe > 0) & (~near_solid_mask)).astype(np.uint8)
        dt = cv2.distanceTransform(fg_probe, cv2.DIST_L2, 5)
        half_w = float(np.percentile(dt[fg_probe > 0], 60))
    else:
        half_w = 2.0

    # Supersample up to 2x (and 1.5x at Ultra HD 2400px) so Potrace fits silky Bezier curves without pixel staircases
    ss = 2.0 if max_side <= 1400 else (1.5 if max_side <= 2600 else 1.0)
    if ss > 1.0:
        up_w, up_h = int(round(w * ss)), int(round(h * ss))
        mask = cv2.resize(mask, (up_w, up_h), interpolation=cv2.INTER_CUBIC)
        thin_px_ss = cv2.resize(thin_px_1x, (up_w, up_h), interpolation=cv2.INTER_NEAREST) > 0
    else:
        thin_px_ss = thin_px_1x > 0

    if corner_style == "sharp":
        # Median filter removes 1px staircase speckles while keeping sharp corners crisp
        k_med = 3 if smoothing in ("low", "medium") else 5
        mask = cv2.medianBlur(mask, k_med)
        _, mask = cv2.threshold(mask, 127, 255, cv2.THRESH_BINARY)
        return mask

    if preserve_lineart:
        # Smooth raster/JPEG edge teeth uniformly so curves never show binary thin/thick transition steps.
        if half_w >= 3.5 and smoothing == "ultra" and corner_style == "smooth":
            heavy = cv2.medianBlur(mask, 5)
        elif half_w >= 2.2 and smoothing in ("high", "ultra") and corner_style == "smooth":
            heavy = cv2.medianBlur(mask, 3)
        else:
            heavy = mask
        base_sigma = {"low": 0.40, "medium": 0.68, "high": 1.02, "ultra": 1.65}.get(smoothing, 0.72)
        if corner_style == "balanced":
            base_sigma *= 0.78
        if upscaled_input:
            base_sigma = max(base_sigma, 0.70) * 1.18
        eff_sigma = min(base_sigma, max(0.55, half_w * 0.48))
        sigma = eff_sigma * ss
        k_g = max(3, int(round(sigma * 4.5)) | 1)
        heavy = cv2.GaussianBlur(heavy, (k_g, k_g), sigma)
        _, mask = cv2.threshold(heavy, 127, 255, cv2.THRESH_BINARY)
        return mask

    if corner_style == "smooth" or smoothing == "ultra":
        # Photo/extracted fills: gentle 3x3 close + moderate Gaussian smoothing (no heavy 5x5 open/close warping)
        k_med = 3
        mask = cv2.medianBlur(mask, k_med)
        sigma = {"low": 0.65, "medium": 0.90, "high": 1.15, "ultra": 1.35}.get(smoothing, 1.0)
        k_g = 5
        mask = cv2.GaussianBlur(mask, (k_g, k_g), sigma)
        _, mask = cv2.threshold(mask, 127, 255, cv2.THRESH_BINARY)
        return mask

    # balanced corner_style: gentle anti-jaggie Gaussian smoothing
    sigma = {"low": 0.50, "medium": 0.75, "high": 1.0, "ultra": 1.2}.get(smoothing, 0.75)
    if sigma > 0.55:
        k_g = 3 if sigma < 0.8 else 5
        mask = cv2.GaussianBlur(mask, (k_g, k_g), sigma)
        _, mask = cv2.threshold(mask, 127, 255, cv2.THRESH_BINARY)
    return mask


def compute_xdog(gray: np.ndarray, sigma: float = 0.8, k: float = 2.0, p: float = 22.0, eps: float = -0.02, phi: float = 12.0) -> np.ndarray:
    """Extended Difference of Gaussians for clean, continuous artistic line extraction."""
    g1 = cv2.GaussianBlur(gray.astype(np.float32) / 255.0, (0, 0), sigma)
    g2 = cv2.GaussianBlur(gray.astype(np.float32) / 255.0, (0, 0), sigma * k)
    diff = (1.0 + p) * g1 - p * g2
    out = np.ones_like(diff, dtype=np.float32)
    mask = diff < eps
    out[mask] = 1.0 + np.tanh(phi * (diff[mask] - eps))
    out = np.clip(out * 255.0, 0, 255).astype(np.uint8)
    # Invert so lines are 255
    _, lines = cv2.threshold(out, 225, 255, cv2.THRESH_BINARY_INV)
    return lines


def compute_foreground_mask(bgr: np.ndarray, alpha: np.ndarray | None) -> np.ndarray:
    """Estimate foreground subject mask using alpha channel or fast GrabCut + border contrast."""
    h, w = bgr.shape[:2]
    if alpha is not None and np.min(alpha) < 245 and np.max(alpha) > 10:
        mask = (alpha > 30).astype(np.uint8) * 255
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        return cv2.dilate(mask, kernel, iterations=2)

    # Border background color estimation in LAB space
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    border_pixels = np.concatenate([
        lab[0, :, :], lab[-1, :, :], lab[:, 0, :], lab[:, -1, :]
    ], axis=0)
    bg_median = np.median(border_pixels, axis=0)
    dist = np.linalg.norm(lab - bg_median, axis=2)

    # If border is fairly uniform, threshold distance + GrabCut refine
    border_std = float(np.mean(np.std(border_pixels, axis=0)))
    if border_std < 18.0:
        fg = (dist > max(12.0, border_std * 1.4)).astype(np.uint8) * 255
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, kernel, iterations=2)
        fg = cv2.dilate(fg, kernel, iterations=2)
        if np.mean(fg > 0) > 0.04:
            return fg

    # Fallback GrabCut on downscaled image for speed
    scale = min(1.0, 320.0 / max(h, w))
    sw, sh = max(32, int(w * scale)), max(32, int(h * scale))
    small = cv2.resize(bgr, (sw, sh), interpolation=cv2.INTER_AREA)
    gc_mask = np.zeros((sh, sw), np.uint8)
    margin_x = max(4, int(sw * 0.06))
    margin_y = max(4, int(sh * 0.06))
    rect = (margin_x, margin_y, max(8, sw - 2 * margin_x), max(8, sh - 2 * margin_y))
    bgd_model = np.zeros((1, 65), np.float64)
    fgd_model = np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(small, gc_mask, rect, bgd_model, fgd_model, 3, cv2.GC_INIT_WITH_RECT)
        fg_small = np.where((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
        if np.mean(fg_small > 0) < 0.05:
            return np.full((h, w), 255, dtype=np.uint8)
        fg_full = cv2.resize(fg_small, (w, h), interpolation=cv2.INTER_NEAREST)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
        return cv2.dilate(fg_full, kernel, iterations=2)
    except Exception:
        return np.full((h, w), 255, dtype=np.uint8)


def load_and_upscale_for_vector(input_path: str, quality: str, max_dim_map: dict, auto_upscale: bool = True) -> tuple[np.ndarray, np.ndarray | None, int, int, float, bool]:
    """Load raster image and progressively upscale low-resolution or 6K-targeted inputs into a clean HD/6K canvas for smooth vectorization."""
    img = cv2.imread(input_path, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise ValueError(f"Unable to read image: {input_path}")

    alpha = None
    if len(img.shape) == 2:
        bgr = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    elif img.shape[2] == 4:
        alpha = img[:, :, 3]
        bgr = img[:, :, :3].copy()
        # Composite transparent areas over white so edges against alpha remain crisp
        alpha_f = (alpha.astype(np.float32) / 255.0)[:, :, None]
        white = np.full_like(bgr, 255, dtype=np.float32)
        bgr = np.clip(bgr.astype(np.float32) * alpha_f + white * (1.0 - alpha_f), 0, 255).astype(np.uint8)
    else:
        bgr = img[:, :, :3]

    orig_h, orig_w = bgr.shape[:2]
    target_max = max_dim_map.get(quality, max_dim_map.get("high", 1600))
    max_side = max(orig_h, orig_w)
    min_side = min(orig_h, orig_w)
    is_low_res = max_side < 1000 or (min_side < 750 and max_side < target_max)

    if auto_upscale and quality == "6k" and max_side < target_max:
        # Upscale uploaded image cleanly up to 6K (6000px) canvas for ultra-crisp vector tracing
        scale = min(12.0, float(target_max) / max_side)
    elif auto_upscale and is_low_res:
        # Automatically elevate low-resolution uploads to at least HD vector resolution (up to 8x)
        hd_floor = 1200 if quality == "standard" else 1600
        target_side = max(target_max, hd_floor)
        desired_scale = max(float(target_side) / max_side, 1000.0 / max(1, min_side))
        scale = min(8.0, float(target_side) / max_side, desired_scale)
    elif max_side > target_max:
        scale = float(target_max) / max_side
    else:
        scale = 1.0

    auto_upscaled = scale > 1.15
    if scale > 1.35:
        # Progressive 2x Lanczos super-resolution + bilateral denoise + gentle edge sharpening
        cur_w, cur_h = orig_w, orig_h
        final_w = max(32, int(round(orig_w * scale)))
        final_h = max(32, int(round(orig_h * scale)))
        while cur_w < final_w or cur_h < final_h:
            step_w = min(final_w, max(cur_w + 1, int(round(cur_w * 2.0))))
            step_h = min(final_h, max(cur_h + 1, int(round(cur_h * 2.0))))
            bgr = cv2.resize(bgr, (step_w, step_h), interpolation=cv2.INTER_LANCZOS4)
            bgr = cv2.bilateralFilter(bgr, 5, 18, 18)
            blur_u = cv2.GaussianBlur(bgr, (0, 0), 1.0)
            bgr = cv2.addWeighted(bgr, 1.16, blur_u, -0.16, 0)
            if alpha is not None:
                alpha = cv2.resize(alpha, (step_w, step_h), interpolation=cv2.INTER_CUBIC)
            cur_w, cur_h = step_w, step_h
    elif abs(scale - 1.0) > 0.02:
        new_w = max(32, int(round(orig_w * scale)))
        new_h = max(32, int(round(orig_h * scale)))
        interp = cv2.INTER_CUBIC if scale > 1.0 else cv2.INTER_AREA
        bgr = cv2.resize(bgr, (new_w, new_h), interpolation=interp)
        if alpha is not None:
            alpha = cv2.resize(alpha, (new_w, new_h), interpolation=interp)

    return bgr, alpha, orig_h, orig_w, float(scale), bool(auto_upscaled)


def preprocess_image(input_path: str, output_path: str, options: dict) -> dict:
    quality = options.get("vector_quality", "high")
    auto_upscale = bool(options.get("auto_upscale", True))
    max_dim_map = {"standard": 1200, "high": 1800, "ultra_hd": 2400, "6k": 6000}
    bgr, alpha, orig_h, orig_w, scale, auto_upscaled = load_and_upscale_for_vector(input_path, quality, max_dim_map, auto_upscale=auto_upscale)

    h, w = bgr.shape[:2]
    style = options.get("style", "stock_line")
    thickness = options.get("line_thickness", "medium")
    detail = options.get("detail_level", "high")
    smoothing = options.get("smoothing", "medium")
    bg_removal = bool(options.get("bg_removal", True))

    # Detail parameters
    detail_cfg = {
        "low":    {"bilateral_d": 11, "sigma_c": 85, "xdog_sigma": 1.35, "canny_lo": 95,  "canny_hi": 200, "min_area": max(18, int((h * w) * 0.00018)), "adapt_c": 11},
        "medium": {"bilateral_d": 9,  "sigma_c": 65, "xdog_sigma": 1.05, "canny_lo": 65,  "canny_hi": 160, "min_area": max(10, int((h * w) * 0.00008)), "adapt_c": 8},
        "high":   {"bilateral_d": 7,  "sigma_c": 45, "xdog_sigma": 0.80, "canny_lo": 45,  "canny_hi": 125, "min_area": max(5,  int((h * w) * 0.00003)), "adapt_c": 6},
        "ultra":  {"bilateral_d": 5,  "sigma_c": 30, "xdog_sigma": 0.62, "canny_lo": 30,  "canny_hi": 95,  "min_area": 3,                               "adapt_c": 4},
    }.get(detail, {
        "bilateral_d": 7, "sigma_c": 45, "xdog_sigma": 0.80, "canny_lo": 45, "canny_hi": 125, "min_area": 6, "adapt_c": 6
    })

    # Apply edge-preserving bilateral filter + mild smoothing
    smooth_passes = {"low": 1, "medium": 2, "high": 3, "ultra": 4}.get(smoothing, 2)
    filtered = bgr.copy()
    for _ in range(smooth_passes):
        filtered = cv2.bilateralFilter(filtered, detail_cfg["bilateral_d"], detail_cfg["sigma_c"], detail_cfg["sigma_c"])

    gray = cv2.cvtColor(filtered, cv2.COLOR_BGR2GRAY)
    clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
    gray_eq = clahe.apply(gray)

    # Check if image is already high-contrast line art (black OR colored ink on clean light paper)
    hist_std = float(np.std(gray))
    hsv_sat = float(np.mean(cv2.cvtColor(filtered, cv2.COLOR_BGR2HSV)[:, :, 1]))
    raw_gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    border_bgr_raw = np.concatenate([
        bgr[:6, :, :].reshape(-1, 3),
        bgr[-6:, :, :].reshape(-1, 3),
        bgr[:, :6, :].reshape(-1, 3),
        bgr[:, -6:, :].reshape(-1, 3),
    ], axis=0)
    border_gray = np.concatenate([gray[:6, :].ravel(), gray[-6:, :].ravel(), gray[:, :6].ravel(), gray[:, -6:].ravel()])
    bg_bgr_raw = np.median(border_bgr_raw, axis=0).astype(np.int16)
    color_delta_raw = np.max(np.abs(bgr.astype(np.int16) - bg_bgr_raw[None, None, :]), axis=2).astype(np.uint8)

    is_bw_lineart = float(np.mean((gray < 45) | (gray > 215))) > 0.82 and hist_std > 45.0
    is_colored_lineart = (
        (not is_bw_lineart)
        and float(np.median(border_gray)) > 218.0
        and float(np.std(border_gray)) < 18.0
        and float(np.mean((color_delta_raw < 24) | (color_delta_raw > 65))) > 0.80
        and 0.004 < float(np.mean(color_delta_raw > 48)) < 0.42
    )
    is_already_lineart = is_bw_lineart or is_colored_lineart
    is_pencil_or_brush = (not is_already_lineart) and float(np.median(gray)) > 195.0 and hsv_sat < 28.0 and hist_std > 3.2

    is_light_artboard = (
        (not is_already_lineart)
        and (not is_pencil_or_brush)
        and float(np.median(border_gray)) > 225.0
        and float(np.std(border_gray)) < 18.0
        and float(np.mean(gray > 222)) > 0.45
    )

    # Style-specific extraction (255 = foreground ink, 0 = background)
    if style == "bw_line_art":
        if is_already_lineart:
            if is_colored_lineart:
                _, lines = cv2.threshold(color_delta_raw, 48, 255, cv2.THRESH_BINARY)
            else:
                _, lines = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        else:
            xdog = compute_xdog(gray_eq, sigma=detail_cfg["xdog_sigma"], k=2.1, p=24.0, eps=-0.025, phi=14.0)
            adapt = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 15, detail_cfg["adapt_c"])
            lines = cv2.bitwise_or(xdog, adapt)
    elif style == "clean_outline":
        edges = cv2.Canny(gray_eq, detail_cfg["canny_lo"], detail_cfg["canny_hi"])
        k_close = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, k_close, iterations=1)
        lines = cv2.dilate(edges, k_close, iterations=1)
        if is_already_lineart:
            _, dark = cv2.threshold(gray, 165, 255, cv2.THRESH_BINARY_INV)
            lines = cv2.bitwise_or(lines, dark)
    elif style == "minimal_line":
        heavy = cv2.GaussianBlur(gray, (5, 5), 1.4)
        xdog = compute_xdog(heavy, sigma=max(1.2, detail_cfg["xdog_sigma"] * 1.45), k=2.2, p=18.0, eps=-0.035, phi=10.0)
        edges = cv2.Canny(heavy, detail_cfg["canny_lo"] + 25, detail_cfg["canny_hi"] + 35)
        k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        lines = cv2.bitwise_or(xdog, cv2.dilate(edges, k3, iterations=1))
        detail_cfg["min_area"] = max(detail_cfg["min_area"] * 2, 20)
    elif style == "smooth_contour":
        pyr = cv2.pyrMeanShiftFiltering(filtered, 12, 24)
        pgray = cv2.cvtColor(pyr, cv2.COLOR_BGR2GRAY)
        edges = cv2.Canny(pgray, detail_cfg["canny_lo"], detail_cfg["canny_hi"])
        xdog = compute_xdog(pgray, sigma=detail_cfg["xdog_sigma"] * 1.15, k=2.0, p=20.0, eps=-0.02, phi=12.0)
        k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        lines = cv2.bitwise_or(xdog, cv2.dilate(edges, k3, iterations=1))
    elif style == "technical_line":
        # Multi-scale Scharr + Canny for crisp CAD / architectural / product linework
        gx = cv2.Scharr(gray_eq, cv2.CV_32F, 1, 0)
        gy = cv2.Scharr(gray_eq, cv2.CV_32F, 0, 1)
        mag = cv2.magnitude(gx, gy)
        mag_u8 = np.clip((mag / (np.max(mag) + 1e-5)) * 255.0, 0, 255).astype(np.uint8)
        _, scharr_lines = cv2.threshold(mag_u8, max(24, int(detail_cfg["canny_lo"] * 0.65)), 255, cv2.THRESH_BINARY)
        canny_lines = cv2.Canny(gray_eq, max(20, detail_cfg["canny_lo"] - 15), detail_cfg["canny_hi"])
        lines = cv2.bitwise_or(scharr_lines, canny_lines)
    elif style == "stock_illustration":
        # Classic stock vector illustration: clean outlines + solid dark shadow regions
        xdog = compute_xdog(gray_eq, sigma=detail_cfg["xdog_sigma"], k=2.0, p=22.0, eps=-0.02, phi=14.0)
        edges = cv2.Canny(gray_eq, detail_cfg["canny_lo"], detail_cfg["canny_hi"])
        k3 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        _, shadows = cv2.threshold(gray, 72, 255, cv2.THRESH_BINARY_INV)
        shadows = cv2.morphologyEx(shadows, cv2.MORPH_OPEN, k3, iterations=1)
        lines = cv2.bitwise_or(xdog, cv2.dilate(edges, k3, iterations=1))
        lines = cv2.bitwise_or(lines, shadows)
    else:
        # stock_line (Default Automatic Stock Line Vector)
        if is_already_lineart:
            # Clean dark or colored line artwork/icons: threshold directly without Canny outer-halo spurs
            if is_colored_lineart:
                _, lines = cv2.threshold(color_delta_raw, 48, 255, cv2.THRESH_BINARY)
            else:
                _, lines = cv2.threshold(gray, 175, 255, cv2.THRESH_BINARY_INV)
        else:
            xdog = compute_xdog(gray_eq, sigma=detail_cfg["xdog_sigma"], k=2.0, p=22.0, eps=-0.02, phi=13.0)
            edges = cv2.Canny(gray_eq, detail_cfg["canny_lo"], detail_cfg["canny_hi"])
            k2 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2, 2))
            lines = cv2.bitwise_or(xdog, cv2.dilate(edges, k2, iterations=1))

    # Background removal
    if bg_removal and not is_already_lineart:
        fg_mask = compute_foreground_mask(bgr, alpha)
        lines = cv2.bitwise_and(lines, fg_mask)
    elif alpha is not None and bg_removal:
        fg_mask = (alpha > 20).astype(np.uint8) * 255
        lines = cv2.bitwise_and(lines, fg_mask)

    # Line thickness adjustment
    if thickness == "thin":
        k_thin = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2, 2))
        eroded = cv2.erode(lines, k_thin, iterations=1)
        # Keep lines if erosion didn't wipe thin strokes
        if np.sum(eroded > 0) > np.sum(lines > 0) * 0.25:
            lines = eroded
    elif thickness == "thick":
        k_thick = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (4, 4))
        lines = cv2.dilate(lines, k_thick, iterations=1)
    elif not is_already_lineart:
        # medium: mild closing on photo-extracted edges only (keeps crisp icon gaps & slots untouched)
        k_med = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2, 2))
        lines = cv2.morphologyEx(lines, cv2.MORPH_CLOSE, k_med, iterations=1)

    # Denoise small isolated dots (preserve crisp stipple dots >= 4px on clean line art)
    effective_min_area = (4 if detail in ("high", "ultra") else 6) if is_already_lineart else detail_cfg["min_area"]
    lines = remove_small_components(lines, effective_min_area)

    # Smooth & refine corners before Potrace
    corner_style = options.get("corner_style", "balanced")
    vector_mode = options.get("vector_mode", "stock_line_only")
    no_fill = bool(options.get("no_fill", False)) or vector_mode == "stock_stroke_only"

    if no_fill:
        if is_already_lineart:
            if is_colored_lineart:
                # Extract colored ink (e.g. blue/brown/red line art) cleanly via raw RGB distance from paper
                local_mean_delta = cv2.GaussianBlur(color_delta_raw, (9, 9), 2.5).astype(np.int16)
                ink_contrast = color_delta_raw.astype(np.int16) - local_mean_delta
                stroke_mask = np.where(
                    (color_delta_raw > 52) | ((color_delta_raw > 34) & (local_mean_delta < 45) & (ink_contrast >= 24)),
                    255,
                    0,
                ).astype(np.uint8)
            else:
                # Threshold unfiltered raw grayscale so 1-2px white separation gaps in dense crowds stay open,
                # while recovering genuine thin dark veins/lines against bright white paper via sign-checked local contrast.
                line_thresh = 198 if scale < 0.95 else 176
                local_mean = cv2.GaussianBlur(raw_gray, (9, 9), 2.5).astype(np.int16)
                vein_contrast = local_mean - raw_gray.astype(np.int16)
                stroke_mask = np.where(
                    (raw_gray < line_thresh) | ((raw_gray < 192) & (local_mean >= 205) & (vein_contrast >= 38)),
                    255,
                    0,
                ).astype(np.uint8)
        elif is_pencil_or_brush:
            # Pencil & Paint Brush illumination normalization: removes paper grain & uneven lighting
            # while keeping faint graphite strokes and tapered brush strokes 100% continuous!
            bg_est = cv2.GaussianBlur(gray, (0, 0), 15.0)
            norm = cv2.divide(gray, np.maximum(bg_est, 1), scale=255)
            # Clean gentle bilateral denoise to suppress fine paper grain
            norm = cv2.bilateralFilter(norm, 7, 35, 35)
            thresh_val = {"low": 218, "medium": 228, "high": 236, "ultra": 242}.get(detail, 232)
            _, stroke_mask = cv2.threshold(norm, thresh_val, 255, cv2.THRESH_BINARY_INV)
            k_seal = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
            stroke_mask = cv2.morphologyEx(stroke_mask, cv2.MORPH_CLOSE, k_seal, iterations=1)
        elif is_light_artboard:
            # Clean colored shapes, colored paint brush strokes, and pastel sketches on a light/white artboard:
            # Measure max RGB color delta from paper background so bright colors (yellow/cyan/red/green) extract
            # cleanly as solid masks or single strokes without hollow Canny double-halos.
            border_bgr = np.concatenate([
                filtered[:6, :].reshape(-1, 3),
                filtered[-6:, :].reshape(-1, 3),
                filtered[:, :6].reshape(-1, 3),
                filtered[:, -6:].reshape(-1, 3),
            ], axis=0)
            bg_bgr = np.median(border_bgr, axis=0).astype(np.int16)
            color_delta = np.max(np.abs(filtered.astype(np.int16) - bg_bgr[None, None, :]), axis=2).astype(np.uint8)
            color_delta = cv2.GaussianBlur(color_delta, (3, 3), 0.75)
            delta_thresh = {"low": 46, "medium": 36, "high": 28, "ultra": 24}.get(detail, 28)
            _, stroke_mask = cv2.threshold(color_delta, delta_thresh, 255, cv2.THRESH_BINARY)
            seal_sz = 5 if max(h, w) >= 1600 else 3
            k_seal = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (seal_sz, seal_sz))
            stroke_mask = cv2.morphologyEx(stroke_mask, cv2.MORPH_CLOSE, k_seal, iterations=1)
        else:
            # Zero-missing-stroke extraction for photos: Canny across Gray + B + G + R + XDoG
            blur_bgr = cv2.GaussianBlur(filtered, (3, 3), 0.9)
            lo_t = max(14, int(detail_cfg["canny_lo"] * 0.40))
            hi_t = max(45, int(detail_cfg["canny_hi"] * 0.50))

            edge_accum = cv2.Canny(cv2.GaussianBlur(gray_eq, (3, 3), 0.9), lo_t, hi_t)
            for ch in range(3):
                ch_blur = blur_bgr[:, :, ch]
                edge_accum = cv2.bitwise_or(edge_accum, cv2.Canny(ch_blur, lo_t, hi_t))

            xdog_ridges = compute_xdog(gray_eq, sigma=0.95, k=1.9, p=18.0, eps=-0.02, phi=11.0)
            stroke_mask = cv2.bitwise_or(edge_accum, xdog_ridges)

            k_seal = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
            stroke_mask = cv2.morphologyEx(stroke_mask, cv2.MORPH_CLOSE, k_seal, iterations=1)

            if bg_removal:
                fg = compute_foreground_mask(bgr, alpha)
                fg = cv2.dilate(fg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)), iterations=1)
                stroke_mask = cv2.bitwise_and(stroke_mask, fg)

        if alpha is not None and bg_removal:
            fg = (alpha > 15).astype(np.uint8) * 255
            fg = cv2.dilate(fg, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)), iterations=1)
            stroke_mask = cv2.bitwise_and(stroke_mask, fg)

        # Remove dust/paper-grain specks while preserving clean stipple dots on line art
        if is_already_lineart:
            min_dust = 4 if detail in ("high", "ultra") else 6
        elif is_pencil_or_brush:
            min_dust = max(12, detail_cfg["min_area"])
        else:
            min_dust = max(6, int(detail_cfg["min_area"] * 0.7))
        stroke_mask = remove_small_components(stroke_mask, min_dust)

        # Measure median foreground stroke width (60th percentile avoids corner/junction inflation so small loops stay hollow)
        detected_stroke_w = 0.0
        if np.any(stroke_mask > 0):
            dt = cv2.distanceTransform(stroke_mask, cv2.DIST_L2, 5)
            dt_fg = dt[stroke_mask > 0]
            if len(dt_fg) > 0:
                detected_stroke_w = float(np.percentile(dt_fg, 60)) * 2.0

        stroke_paths, has_solid = trace_mask_to_single_strokes(
            stroke_mask,
            smoothing=smoothing,
            corner_style=corner_style,
            detail_level=detail,
            solid_mask_out=output_path,
        )
        return {
            "width": int(w),
            "height": int(h),
            "original_width": int(orig_w),
            "original_height": int(orig_h),
            "mode": "single_stroke",
            "paths": stroke_paths,
            "has_solid_mask": bool(has_solid),
            "detected_stroke_width": round(detected_stroke_w, 2),
        }

    if is_already_lineart and style in ("bw_line_art", "stock_line"):
        # Use un-filtered anti-aliased ink intensity (grayscale or RGB delta for colored ink) and supersample
        # smoothly so curves become pure continuous Beziers with zero 45° bevels or slanted bars.
        if is_colored_lineart:
            ink_val = np.clip((color_delta_raw.astype(np.float32) - 48.0) * 3.0 + 127.0, 0, 255).astype(np.uint8)
            soft_mask = ink_val
        else:
            cutoff = {"thin": 152.0, "medium": 178.0, "thick": 205.0}.get(thickness, 178.0)
            soft_mask = np.clip((cutoff - raw_gray.astype(np.float32)) * 3.0 + 127.0, 0, 255).astype(np.uint8)
        if alpha is not None and bg_removal:
            fg_mask = (alpha > 20).astype(np.uint8) * 255
            soft_mask = cv2.bitwise_and(soft_mask, fg_mask)
        keep_mask = remove_small_components(((soft_mask >= 127).astype(np.uint8)) * 255, effective_min_area)
        keep_dilated = cv2.dilate(keep_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)), iterations=1)
        soft_mask = cv2.bitwise_and(soft_mask, keep_dilated)
        lines = refine_mask_corners_and_smooth(soft_mask, smoothing, corner_style, preserve_lineart=True)
    else:
        lines = refine_mask_corners_and_smooth(lines, smoothing, corner_style, preserve_lineart=(is_already_lineart or is_light_artboard))
    out_h, out_w = lines.shape[:2]

    # Potrace expects black ink (0) on white paper (255)
    potrace_bitmap = 255 - lines
    cv2.imwrite(output_path, potrace_bitmap)

    fg_ratio = float(np.mean(lines > 0))
    return {
        "width": int(out_w),
        "height": int(out_h),
        "original_width": int(orig_w),
        "original_height": int(orig_h),
        "auto_upscaled": bool(auto_upscaled),
        "upscale_factor": round(scale, 2),
        "is_already_lineart": bool(is_already_lineart),
        "foreground_coverage": round(fg_ratio, 4),
    }


def preprocess_color_layers(input_path: str, output_dir: str, options: dict) -> dict:
    """Quantize image into clean flat color regions and export per-color binary masks for Potrace."""
    os.makedirs(output_dir, exist_ok=True)
    quality = options.get("vector_quality", "high")
    auto_upscale = bool(options.get("auto_upscale", True))
    max_dim_map = {"standard": 1100, "high": 1600, "ultra_hd": 2200, "6k": 6000}
    bgr, alpha, orig_h, orig_w, scale, auto_upscaled = load_and_upscale_for_vector(input_path, quality, max_dim_map, auto_upscale=auto_upscale)

    h, w = bgr.shape[:2]
    smoothing = options.get("smoothing", "medium")
    corner_style = options.get("corner_style", "balanced")
    no_fill = bool(options.get("no_fill", False)) or options.get("vector_mode") == "color_stroke"
    detail = options.get("detail_level", "high")
    bg_removal = bool(options.get("bg_removal", True))
    color_count = max(2, min(20, int(options.get("color_count", 8))))

    raw_bgr = bgr.copy()
    raw_lab = cv2.cvtColor(raw_bgr, cv2.COLOR_BGR2LAB)
    is_flat_bg = False
    bg_bgr = np.array([255, 255, 255], dtype=np.int16)
    bg_lab = np.array([255.0, 128.0, 128.0], dtype=np.float32)
    fg_rgb_delta = None
    thin_core = np.zeros((h, w), dtype=bool)
    fg_eroded_init = None

    # Exact non-dilated foreground matte so white halos never wrap icons & shallow outer dome curves keep subpixel antialiasing
    if bg_removal:
        if alpha is not None and np.min(alpha) < 245 and np.max(alpha) > 10:
            fg_alpha = alpha.astype(np.float32)
            fg_bool = alpha > 80
            is_flat_bg = True
        else:
            border_lab = np.concatenate([
                raw_lab[:6, :, :].reshape(-1, 3),
                raw_lab[-6:, :, :].reshape(-1, 3),
                raw_lab[:, :6, :].reshape(-1, 3),
                raw_lab[:, -6:, :].reshape(-1, 3),
            ], axis=0).astype(np.float32)
            border_bgr = np.concatenate([
                raw_bgr[:6, :, :].reshape(-1, 3),
                raw_bgr[-6:, :, :].reshape(-1, 3),
                raw_bgr[:, :6, :].reshape(-1, 3),
                raw_bgr[:, -6:, :].reshape(-1, 3),
            ], axis=0)
            border_std = float(np.mean(np.std(border_lab, axis=0)))
            border_med_lab = np.median(border_lab, axis=0).astype(np.float32)
            border_dist = np.linalg.norm(border_lab - border_med_lab[None, :], axis=1)
            is_flat_border = (border_std < 18.0) or (float(np.percentile(border_dist, 80)) < 12.0 and float(np.mean(np.linalg.norm(raw_lab.astype(np.float32) - border_med_lab[None, None, :], axis=2) < 18.0)) > 0.25)
            if is_flat_border:
                is_flat_bg = True
                clean_border = border_dist < 15.0
                bg_bgr = np.median(border_bgr[clean_border] if np.any(clean_border) else border_bgr, axis=0).astype(np.int16)
                bg_lab = np.median(border_lab[clean_border] if np.any(clean_border) else border_lab, axis=0).astype(np.float32)
                fg_src = cv2.bilateralFilter(raw_bgr, 5, 22, 22)
                fg_src_lab = cv2.cvtColor(fg_src, cv2.COLOR_BGR2LAB)
                fg_rgb_delta = np.max(np.abs(fg_src.astype(np.int16) - bg_bgr[None, None, :]), axis=2).astype(np.float32)
                fg_lab_dist = np.linalg.norm(fg_src_lab.astype(np.float32) - bg_lab[None, None, :], axis=2)
                # Continuous subpixel outer boundary alpha + boolean interior mask (centered ramp protects thin anti-aliased lines)
                fg_score = np.maximum(fg_rgb_delta * (127.5 / 22.0), fg_lab_dist * (127.5 / 13.5))
                fg_ramp = np.clip((fg_score - 127.5) * 2.1 + 127.5, 0.0, 255.0)
                fg_blur = cv2.GaussianBlur(fg_ramp, (3, 3), 0.65)
                fg_bool = (fg_rgb_delta > 22) | (fg_lab_dist > 13.5)
                # Seal tiny 1-2px JPEG grain pinholes while preserving genuine small white details (e.g. salt dots, thin rim gaps)
                hole_cap = max(4, int(h * w * 0.000003))
                inv_fg = (~fg_bool).astype(np.uint8)
                n_h, h_lbl, h_stats, _ = cv2.connectedComponentsWithStats(inv_fg, connectivity=8)
                if n_h > 1:
                    small_holes = np.where((h_stats[1:, cv2.CC_STAT_AREA] <= hole_cap) & (h_stats[1:, cv2.CC_STAT_LEFT] > 0) & (h_stats[1:, cv2.CC_STAT_TOP] > 0))[0] + 1
                    if len(small_holes) > 0:
                        fg_bool |= np.isin(h_lbl, small_holes)
                # Keep smooth AA blur on solid boundaries, while preventing thin 1-2px strokes from dropping below 127
                fg_eroded_init = cv2.erode((fg_bool.astype(np.uint8)) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1) > 0
                near_solid = cv2.dilate(fg_eroded_init.astype(np.uint8) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1) > 0
                thin_core = fg_bool & (~near_solid)
                fg_alpha = np.where(thin_core, np.maximum(fg_ramp, np.maximum(fg_blur, 165.0)), fg_blur)
            else:
                fg_mask = compute_foreground_mask(raw_bgr, alpha)
                fg_bool = fg_mask > 0
                fg_alpha = cv2.GaussianBlur(fg_mask.astype(np.float32), (3, 3), 0.7)
    else:
        fg_bool = np.ones((h, w), dtype=bool)
        fg_alpha = np.full((h, w), 255.0, dtype=np.float32)

    if np.sum(fg_bool) < 32:
        fg_bool = np.ones((h, w), dtype=bool)
        fg_alpha = np.full((h, w), 255.0, dtype=np.float32)

    # On flat artboards, avoid pyrMeanShiftFiltering (which introduces 10px spatial ripples on curved color seams)
    if is_flat_bg:
        if (not no_fill) and smoothing in ("high", "ultra"):
            filtered = cv2.bilateralFilter(raw_bgr, 7, 38, 38)
        else:
            filtered = cv2.bilateralFilter(raw_bgr, 5, 28, 28)
    else:
        filtered = cv2.pyrMeanShiftFiltering(raw_bgr, 10, 22)
        for _ in range({"low": 1, "medium": 1, "high": 2, "ultra": 2}.get(smoothing, 1)):
            filtered = cv2.bilateralFilter(filtered, 7, 45, 45)

    lab_filtered = cv2.cvtColor(filtered, cv2.COLOR_BGR2LAB)

    # Chroma-weighted LAB clustering sampled primarily from low-gradient interior pixels (keeps pastel & saturated hues faithful!)
    gray_f = cv2.cvtColor(filtered, cv2.COLOR_BGR2GRAY)
    gx = cv2.Sobel(gray_f, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray_f, cv2.CV_32F, 0, 1, ksize=3)
    grad = cv2.magnitude(gx, gy)
    fg_eroded = fg_eroded_init if fg_eroded_init is not None else (cv2.erode((fg_bool.astype(np.uint8)) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1) > 0)
    solid_core_bool = (fg_eroded & (grad < 12.0)) if is_flat_bg else np.zeros((h, w), dtype=bool)
    total_core = int(np.sum(solid_core_bool))
    k_blob = max(9, int(round(max(h, w) * 0.006)) | 1)
    solid_blobs = (cv2.erode((fg_bool.astype(np.uint8)) * 255, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_blob, k_blob)), iterations=1) > 0) if is_flat_bg else np.zeros((h, w), dtype=bool)
    is_thin_dominant = is_flat_bg and (
        (total_core < max(120, int(np.sum(fg_bool) * 0.12)))
        or (int(np.sum(solid_blobs)) < max(120, int(np.sum(fg_bool) * 0.08)))
    )
    if is_thin_dominant and fg_rgb_delta is not None:
        # Exclude anti-aliased ramps around thin strokes so K-Means fits pure ink cores
        local_peak_delta = cv2.dilate(fg_rgb_delta, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
        interior_bool = fg_bool & (fg_rgb_delta >= np.maximum(24.0, local_peak_delta * 0.72))
    else:
        interior_bool = fg_bool & (grad < (20.0 if is_flat_bg else 28.0))
    if np.sum(interior_bool) < max(64, int(np.sum(fg_bool) * 0.10)):
        interior_bool = fg_bool

    lab_f32 = cv2.cvtColor(filtered if (is_flat_bg and scale > 1.2) else (raw_bgr if is_flat_bg else filtered), cv2.COLOR_BGR2LAB).astype(np.float32)
    chroma_boost = 1.18 if is_flat_bg else 1.45
    lab_weighted = lab_f32.copy()
    lab_weighted[:, :, 1] = 128.0 + (lab_f32[:, :, 1] - 128.0) * chroma_boost
    lab_weighted[:, :, 2] = 128.0 + (lab_f32[:, :, 2] - 128.0) * chroma_boost

    train_pixels = lab_weighted[interior_bool].reshape(-1, 3)
    if len(train_pixels) > 45000:
        step = max(1, len(train_pixels) // 45000)
        sample = train_pixels[::step]
    else:
        sample = train_pixels

    k = min(color_count, max(2, len(sample)))
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 25, 0.8)
    _, labels_km, centers_w = cv2.kmeans(sample, k, None, criteria, 5, cv2.KMEANS_PP_CENTERS)

    # Deduplicate near-identical centers and anti-aliased fringe clusters blending linearly toward background
    merge_de = 6.5 if is_flat_bg else 4.5
    counts_km = np.bincount(labels_km.flatten(), minlength=k)
    core_counts = np.zeros(k, dtype=np.int64)
    if total_core > 0:
        core_pix = lab_weighted[solid_core_bool]
        core_dists = np.linalg.norm(core_pix[:, None, :] - centers_w[None, :, :], axis=2)
        core_counts = np.bincount(np.argmin(core_dists, axis=1), minlength=k)
    if is_flat_bg and is_thin_dominant:
        c_bg_dist = np.array([
            float(np.linalg.norm(
                np.array([c[0], 128.0 + (c[1] - 128.0) / chroma_boost, 128.0 + (c[2] - 128.0) / chroma_boost], dtype=np.float32) - bg_lab
            ))
            for c in centers_w
        ], dtype=np.float32)
        score_km = (counts_km >= max(8, len(sample) // 250)).astype(np.float32) * (c_bg_dist ** 2) * np.sqrt(np.maximum(1.0, counts_km))
        order_km = np.argsort(-score_km)
    else:
        order_km = np.argsort(-(core_counts * 4 + counts_km) if total_core > 0 else -counts_km)
    bg_bgr_f = bg_bgr.astype(np.float32)
    kept_centers = []
    for idx in order_km:
        c = centers_w[idx]
        c_unw = np.array([c[0], 128.0 + (c[1] - 128.0) / chroma_boost, 128.0 + (c[2] - 128.0) / chroma_boost], dtype=np.float32)
        c_ch = float(np.hypot(c_unw[1] - 128.0, c_unw[2] - 128.0))
        core_cnt = int(core_counts[idx])
        core_frac = float(core_cnt) / max(1, total_core) if total_core > 0 else 0.0
        duplicate = False
        for k_idx, kc in enumerate(kept_centers):
            kc_unw = np.array([kc[0], 128.0 + (kc[1] - 128.0) / chroma_boost, 128.0 + (kc[2] - 128.0) / chroma_boost], dtype=np.float32)
            kc_ch = float(np.hypot(kc_unw[1] - 128.0, kc_unw[2] - 128.0))
            de = float(np.linalg.norm(c_unw - kc_unw))
            dl = abs(float(c_unw[0]) - float(kc_unw[0]))
            de_ab = float(np.hypot(float(c_unw[1]) - float(kc_unw[1]), float(c_unw[2]) - float(kc_unw[2])))
            same_neutral_dark = c_ch < 12.0 and kc_ch < 12.0 and float(c_unw[0]) < 85.0 and float(kc_unw[0]) < 85.0 and dl < 18.0
            same_thin_ink_hue = False
            if is_flat_bg and is_thin_dominant and c_ch > 14.0 and kc_ch > 14.0 and dl < 32.0:
                cos_hue = ((float(c_unw[1]) - 128.0) * (float(kc_unw[1]) - 128.0) + (float(c_unw[2]) - 128.0) * (float(kc_unw[2]) - 128.0)) / (c_ch * kc_ch)
                same_thin_ink_hue = cos_hue > 0.93
            same_tiny_shade = is_flat_bg and (
                (de_ab < 10.0 and dl < 14.0)
                or (de < 16.5 and dl < 10.5)
                or (total_core > 0 and core_frac < 0.04 and core_cnt < 900 and de < 22.0 and dl < 16.0)
                or (total_core > 0 and core_frac < 0.015 and core_cnt < 500 and (de < 24.0 or (de_ab < 8.0 and dl < 36.0)))
                or same_thin_ink_hue
            )
            aa_bg_fringe = False
            replace_with_deeper = same_thin_ink_hue and (float(np.linalg.norm(c_unw - bg_lab)) > float(np.linalg.norm(kc_unw - bg_lab)))
            check_aa_fringe = is_flat_bg and (is_thin_dominant or total_core == 0 or (core_cnt < 500 and core_frac < 0.025))
            if check_aa_fringe:
                if bg_removal and total_core > 0 and core_frac < 0.02 and float(np.linalg.norm(c_unw - bg_lab)) < 24.0:
                    aa_bg_fringe = True
                else:
                    c_deeper_lab = float(np.linalg.norm(c_unw - bg_lab)) > float(np.linalg.norm(kc_unw - bg_lab))
                    if is_thin_dominant or total_core == 0 or not c_deeper_lab:
                        deep_lab, tint_lab = (c_unw, kc_unw) if c_deeper_lab else (kc_unw, c_unw)
                        v_bg = bg_lab - deep_lab
                        v_norm2 = float(np.dot(v_bg, v_bg))
                        if v_norm2 > 100.0:
                            diff_c = tint_lab - deep_lab
                            t_bg = float(np.dot(diff_c, v_bg)) / v_norm2
                            perp_bg = float(np.linalg.norm(diff_c - t_bg * v_bg))
                            if (0.04 < t_bg < 1.02) and (perp_bg < (8.0 if total_core == 0 else 11.5)):
                                aa_bg_fringe = True
                                replace_with_deeper = c_deeper_lab
                    if not aa_bg_fringe:
                        # Linear anti-aliased edge blends follow a straight chord in sRGB/BGR rather than curved LAB
                        kc_bgr = cv2.cvtColor(np.clip(kc_unw, 0, 255).astype(np.uint8).reshape(1, 1, 3), cv2.COLOR_LAB2BGR)[0, 0].astype(np.float32)
                        c_bgr = cv2.cvtColor(np.clip(c_unw, 0, 255).astype(np.uint8).reshape(1, 1, 3), cv2.COLOR_LAB2BGR)[0, 0].astype(np.float32)
                        c_deeper = float(np.linalg.norm(c_bgr - bg_bgr_f)) > float(np.linalg.norm(kc_bgr - bg_bgr_f))
                        if is_thin_dominant or total_core == 0 or not c_deeper:
                            deep_bgr, tint_bgr = (c_bgr, kc_bgr) if c_deeper else (kc_bgr, c_bgr)
                            v_rgb = bg_bgr_f - deep_bgr
                            v_rgb_n2 = float(np.dot(v_rgb, v_rgb))
                            if v_rgb_n2 > 400.0:
                                diff_rgb = tint_bgr - deep_bgr
                                t_rgb = float(np.dot(diff_rgb, v_rgb)) / v_rgb_n2
                                perp_rgb = float(np.linalg.norm(diff_rgb - t_rgb * v_rgb))
                                perp_rgb_thresh = max(24.0, float(np.sqrt(v_rgb_n2)) * 0.11)
                                if (0.04 < t_rgb < 1.02) and (perp_rgb < perp_rgb_thresh):
                                    aa_bg_fringe = True
                                    replace_with_deeper = c_deeper
            if de < merge_de or same_neutral_dark or same_tiny_shade or aa_bg_fringe:
                if replace_with_deeper and is_thin_dominant:
                    kept_centers[k_idx] = c
                duplicate = True
                break
        if not duplicate:
            kept_centers.append(c)
    if kept_centers:
        centers_w = np.array(kept_centers, dtype=np.float32)
        k = len(centers_w)

    # Propagate strictly interior solid colors (eroded away from paper edge AND low gradient) across
    # BOTH outer paper edges AND interior color seams so AA-blended seam pixels never spawn 3rd-color worms or gaps.
    lab_clean = lab_weighted.copy()
    if is_flat_bg:
        solid_seeds = ((fg_eroded & (grad < 20.0)) | interior_bool) if is_thin_dominant else (fg_eroded & (grad < 20.0))
        if not np.any(solid_seeds):
            solid_seeds = fg_eroded
        if np.any(solid_seeds):
            seam_and_edge = fg_bool & (~solid_seeds)
            if np.any(seam_and_edge):
                solid_u8 = solid_seeds.astype(np.uint8)
                _, nearest_labels = cv2.distanceTransformWithLabels(1 - solid_u8, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
                seed_ys, seed_xs = np.where(solid_u8 > 0)
                flat_coords = np.column_stack((seed_ys, seed_xs))
                lbl_edge = nearest_labels[seam_and_edge] - 1
                valid = (lbl_edge >= 0) & (lbl_edge < len(flat_coords))
                ey, ex = np.where(seam_and_edge)
                ey, ex, lbl_edge = ey[valid], ex[valid], lbl_edge[valid]
                sy = flat_coords[lbl_edge, 0]
                sx = flat_coords[lbl_edge, 1]
                # Copy pure interior color within radius (4px for thin strokes, 8px for solid cores)
                dist_sq = (ey - sy) ** 2 + (ex - sx) ** 2
                close = dist_sq <= (16 if is_thin_dominant else 64)
                lab_clean[ey[close], ex[close]] = lab_weighted[sy[close], sx[close]]

    # Smooth distance field only on textured/photo inputs; flat illustrations keep razor-sharp seam intersections
    dist_map = np.zeros((h, w, k), dtype=np.float32)
    for idx in range(k):
        d = np.linalg.norm(lab_clean - centers_w[idx][None, None, :], axis=2)
        if (not is_flat_bg) and (smoothing in ("high", "ultra") or corner_style == "smooth"):
            d = cv2.GaussianBlur(d, (5, 5), 0.85)
        dist_map[:, :, idx] = d

    # Prevent saturated color clusters (e.g. Sky Blue) from claiming pure grayscale antialiased pixels on B&W icons
    chroma_raw = np.hypot(lab_f32[:, :, 1] - 128.0, lab_f32[:, :, 2] - 128.0)
    local_max_chroma = cv2.dilate(chroma_raw, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1)
    gray_zone = local_max_chroma < 14.0
    cluster_chromas = [float(np.hypot((float(c[1]) - 128.0) / chroma_boost, (float(c[2]) - 128.0) / chroma_boost)) for c in centers_w]
    if any(ch < 16.0 for ch in cluster_chromas):
        for idx, ch in enumerate(cluster_chromas):
            if ch >= 16.0:
                dist_map[:, :, idx][gray_zone] += 800.0

    nearest_full = np.argmin(dist_map, axis=2)
    label_map = np.full((h, w), -1, dtype=np.int32)
    label_map[fg_bool] = nearest_full[fg_bool]
    if bg_removal:
        label_map[:6, :] = -1
        label_map[-6:, :] = -1
        label_map[:, :6] = -1
        label_map[:, -6:] = -1
        fg_alpha[:6, :] = 0.0
        fg_alpha[-6:, :] = 0.0
        fg_alpha[:, :6] = 0.0
        fg_alpha[:, -6:] = 0.0

    # Clean 1px seam whiskers on flat illustrations by voting isolated pixels into their dominant neighbor cluster
    if is_flat_bg and k > 1:
        k_ones = np.ones((3, 3), dtype=np.float32)
        votes = np.zeros((k, h, w), dtype=np.float32)
        for j in range(k):
            votes[j] = cv2.filter2D((label_map == j).astype(np.float32), -1, k_ones, borderType=cv2.BORDER_REPLICATE)
        best_nb = np.argmax(votes, axis=0)
        cur_votes = np.take_along_axis(votes, np.clip(label_map, 0, k - 1)[None, :, :], axis=0)[0]
        whisker = (label_map >= 0) & (cur_votes <= 2.0)
        label_map[whisker] = best_nb[whisker]

    min_area = {
        "low": max(60, int(h * w * 0.0005)),
        "medium": max(36, int(h * w * 0.00022)),
        "high": max(24, int(h * w * 0.0001)),
        "ultra": max(18, int(h * w * 0.00003)),
    }.get(detail, 24)
    if is_thin_dominant:
        min_area = {"low": 14, "medium": 8, "high": 4, "ultra": 2}.get(detail, 4)
    elif not no_fill and is_flat_bg:
        min_area = max(min_area, int(h * w * 0.00003))

    # Reassign tiny foreign-cluster border slivers (< min_area) back to their adjacent surviving foreground cluster
    # so border anti-aliasing never turns into bitten white chips when small specks are removed.
    if is_flat_bg and k > 1:
        orphan_mask = np.zeros((h, w), dtype=bool)
        valid_seed_mask = np.zeros((h, w), dtype=bool)
        for j in range(k):
            cj_u8 = (label_map == j).astype(np.uint8)
            if not np.any(cj_u8):
                continue
            num_cc, cc_lbl, cc_stats, _ = cv2.connectedComponentsWithStats(cj_u8, connectivity=8)
            small_cids = np.where(cc_stats[1:, cv2.CC_STAT_AREA] < min_area)[0] + 1
            large_cids = np.where(cc_stats[1:, cv2.CC_STAT_AREA] >= min_area)[0] + 1
            if len(small_cids) > 0:
                orphan_mask |= np.isin(cc_lbl, small_cids)
            if len(large_cids) > 0:
                valid_seed_mask |= np.isin(cc_lbl, large_cids)
        if np.any(orphan_mask) and np.any(valid_seed_mask):
            seed_u8 = valid_seed_mask.astype(np.uint8)
            _, nearest_lbl = cv2.distanceTransformWithLabels(1 - seed_u8, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
            sy_all, sx_all = np.where(seed_u8 > 0)
            coords = np.column_stack((sy_all, sx_all))
            oy, ox = np.where(orphan_mask)
            ol = nearest_lbl[orphan_mask] - 1
            ok_o = (ol >= 0) & (ol < len(coords))
            oy, ox, ol = oy[ok_o], ox[ok_o], ol[ok_o]
            nsy, nsx = coords[ol, 0], coords[ol, 1]
            near_enough = ((oy - nsy) ** 2 + (ox - nsx) ** 2) <= 25
            label_map[oy[near_enough], ox[near_enough]] = label_map[nsy[near_enough], nsx[near_enough]]

    # Remove 1-2px wide anti-aliased transition slivers clinging to boundaries of other color layers
    if is_flat_bg and (not no_fill) and k > 1:
        k3 = np.ones((3, 3), dtype=np.uint8)
        sliver_mask = np.zeros((h, w), dtype=bool)
        core_mask_all = np.zeros((h, w), dtype=bool)
        for j in range(k):
            cj_u8 = (label_map == j).astype(np.uint8)
            if not np.any(cj_u8):
                continue
            num_cc, cc_lbl, cc_stats, _ = cv2.connectedComponentsWithStats(cj_u8, connectivity=8)
            other_fg = (label_map >= 0) & (label_map != j)
            other_near = cv2.dilate(other_fg.astype(np.uint8), k3, iterations=1) > 0
            for cid in range(1, num_cc):
                comp = cc_lbl == cid
                eroded = cv2.erode(comp.astype(np.uint8), k3, iterations=1)
                if np.any(eroded > 0):
                    core_mask_all |= comp
                    continue
                # Zero 3x3 core: check if this thin 1-2px strip clings to another color layer on a gradient edge
                touch_frac = float(np.sum(comp & other_near)) / max(1, int(cc_stats[cid, cv2.CC_STAT_AREA]))
                if touch_frac >= 0.35 and float(np.median(grad[comp])) > 16.0:
                    sliver_mask |= comp
                else:
                    core_mask_all |= comp
        if np.any(sliver_mask) and np.any(core_mask_all):
            seed_u8 = core_mask_all.astype(np.uint8)
            _, nearest_lbl = cv2.distanceTransformWithLabels(1 - seed_u8, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
            sy_all, sx_all = np.where(seed_u8 > 0)
            coords = np.column_stack((sy_all, sx_all))
            oy, ox = np.where(sliver_mask)
            ol = nearest_lbl[sliver_mask] - 1
            ok_o = (ol >= 0) & (ol < len(coords))
            oy, ox, ol = oy[ok_o], ox[ok_o], ol[ok_o]
            nsy, nsx = coords[ol, 0], coords[ol, 1]
            near_enough = ((oy - nsy) ** 2 + (ox - nsx) ** 2) <= 25
            label_map[oy[near_enough], ox[near_enough]] = label_map[nsy[near_enough], nsx[near_enough]]

    final_w, final_h = w, h
    layers = []
    fg_union_1x = (label_map >= 0).astype(np.uint8) * 255
    for idx in range(k):
        hard_mask = (label_map == idx).astype(np.uint8) * 255
        area = int(np.sum(hard_mask > 0))
        if area < min_area:
            continue

        # Compute exact median color from interior pixels of this cluster so pastel/sky blues never desaturate toward halo gray
        cluster_mask = label_map == idx
        pure_mask = cluster_mask & (grad < 28.0)
        if is_thin_dominant and fg_rgb_delta is not None:
            core_thresh = float(np.percentile(fg_rgb_delta[cluster_mask], 90))
            ink_mask = cluster_mask & (fg_rgb_delta >= core_thresh)
            if int(np.sum(ink_mask)) < 8:
                core_thresh = float(np.percentile(fg_rgb_delta[cluster_mask], 72))
                ink_mask = cluster_mask & (fg_rgb_delta >= core_thresh)
            med_bgr = np.median(raw_bgr[ink_mask], axis=0) if int(np.sum(ink_mask)) >= 8 else np.median(raw_bgr[cluster_mask], axis=0)
        elif int(np.sum(pure_mask)) >= 16:
            med_bgr = np.median(raw_bgr[pure_mask], axis=0)
        else:
            med_bgr = np.median(raw_bgr[cluster_mask], axis=0)
        b, g, r = [int(round(v)) for v in med_bgr]

        # Skip any residual background cluster matching the flat paper canvas
        if bg_removal and is_flat_bg:
            c_rgb_delta = max(abs(b - int(bg_bgr[0])), abs(g - int(bg_bgr[1])), abs(r - int(bg_bgr[2])))
            if c_rgb_delta < 28:
                continue

        hard_mask = remove_small_components(hard_mask, min_area)
        cleaned_area = int(np.sum(hard_mask > 0))
        if cleaned_area < min_area:
            continue

        hex_color = f"#{r:02x}{g:02x}{b:02x}"
        fg_layer_alpha = fg_alpha.copy() if is_flat_bg else fg_alpha
        if bg_removal and is_flat_bg:
            fg_layer_alpha[:6, :] = 0.0
            fg_layer_alpha[-6:, :] = 0.0
            fg_layer_alpha[:, :6] = 0.0
            fg_layer_alpha[:, -6:] = 0.0

        if no_fill:
            other_idxs = [j for j in range(k) if j != idx]
            if other_idxs:
                best_other = np.min(dist_map[:, :, other_idxs], axis=2)
                seam_margin = best_other - dist_map[:, :, idx]
                soft_seam = np.clip(seam_margin * 10.0 + 132.0, 0.0, 255.0)
                soft_layer = np.minimum(fg_layer_alpha, soft_seam).astype(np.uint8)
            else:
                soft_layer = np.clip(fg_layer_alpha, 0.0, 255.0).astype(np.uint8)
            keep_dilated = cv2.dilate(hard_mask, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)), iterations=1)
            soft_layer = cv2.bitwise_and(soft_layer, keep_dilated)

            blur_sigma = 0.55 if smoothing in ("high", "ultra") else 0.40
            soft_blurred = cv2.GaussianBlur(soft_layer, (3, 3), blur_sigma)
            if is_flat_bg:
                soft_blurred = np.where(thin_core & (hard_mask > 0), np.maximum(soft_blurred, 180), soft_blurred)
            stroke_bin = np.where(soft_blurred >= 127, 255, 0).astype(np.uint8)
            stroke_bin = remove_small_components(stroke_bin, min_area)
            if int(np.sum(stroke_bin > 0)) < min_area:
                continue
            solid_file = os.path.join(output_dir, f"solid_{idx}.png")
            stroke_paths, has_solid = trace_mask_to_single_strokes(
                stroke_bin,
                smoothing=smoothing,
                corner_style=corner_style,
                detail_level=detail,
                solid_mask_out=solid_file,
            )
            if stroke_paths or has_solid:
                layer_entry = {"color": hex_color, "area": cleaned_area, "paths": stroke_paths}
                if has_solid and os.path.exists(solid_file):
                    layer_entry["solid_file"] = solid_file
                layers.append(layer_entry)
        else:
            layers.append({"idx": idx, "color": hex_color, "area": cleaned_area, "mask": hard_mask, "fg_alpha": fg_layer_alpha})

    # Sort largest base regions first, finest highlights on top
    layers.sort(key=lambda item: item["area"], reverse=True)

    # Reassign any interior foreground pixels dropped by per-layer speck removal to the nearest surviving layer
    # so textured/vintage color fills never develop white pinhole speckles.
    if not no_fill and len(layers) > 1:
        k_erode_inner = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        inner_fg = cv2.erode(fg_union_1x, k_erode_inner, iterations=1) > 0
        covered = np.zeros((h, w), dtype=bool)
        for item in layers:
            covered |= (item["mask"] > 0)
        missing = inner_fg & (~covered)
        if np.any(missing) and np.any(covered):
            cov_u8 = covered.astype(np.uint8)
            _, nearest_cov = cv2.distanceTransformWithLabels(1 - cov_u8, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
            cy_all, cx_all = np.where(cov_u8 > 0)
            cov_coords = np.column_stack((cy_all, cx_all))
            my, mx = np.where(missing)
            ml = nearest_cov[missing] - 1
            ok_m = (ml >= 0) & (ml < len(cov_coords))
            my, mx, ml = my[ok_m], mx[ok_m], ml[ok_m]
            nsy, nsx = cov_coords[ml, 0], cov_coords[ml, 1]
            near_m = ((my - nsy) ** 2 + (mx - nsx) ** 2) <= 64
            my, mx, nsy, nsx = my[near_m], mx[near_m], nsy[near_m], nsx[near_m]
            for item in layers:
                hit = item["mask"][nsy, nsx] > 0
                if np.any(hit):
                    item["mask"][my[hit], mx[hit]] = 255

    # For filled color layers, tuck a clean 2px under-lap apron strictly inside upper layers & 2px inside outer silhouette
    # BEFORE 2x cubic supersampling & subpixel smoothing so touching seams have ZERO gaps, ZERO worms, and silky curves!
    if not no_fill and layers:
        k_erode_outer = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        k_apron = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        safe_fg_1x = cv2.erode(fg_union_1x, k_erode_outer, iterations=1)
        upper_union_1x = np.zeros((h, w), dtype=np.uint8)
        exported_layers = []
        for item in reversed(layers):
            m_1x = item["mask"]
            fg_a = item["fg_alpha"]
            if np.any(upper_union_1x > 0):
                upper_inset = cv2.erode(upper_union_1x, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)), iterations=1)
                safe_upper = cv2.bitwise_and(upper_inset, safe_fg_1x)
                apron_1x = cv2.bitwise_and(cv2.dilate(m_1x, k_apron, iterations=1), safe_upper)
                combined_1x = cv2.bitwise_or(m_1x, apron_1x)
            else:
                combined_1x = m_1x
            upper_union_1x = cv2.bitwise_or(upper_union_1x, m_1x)

            # Smooth interior seams gently while preserving outer anti-aliased contour fidelity
            soft_1x = cv2.GaussianBlur(combined_1x, (3, 3), 0.65)
            outer_pad = cv2.dilate(combined_1x, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3)), iterations=1) & (combined_1x == 0) & (~safe_fg_1x)
            soft_1x = np.where(outer_pad > 0, np.minimum(fg_a, soft_1x).astype(np.uint8), soft_1x)
            if is_flat_bg:
                soft_1x = np.where(thin_core & (combined_1x > 0), np.maximum(soft_1x, np.maximum(fg_a, 175).astype(np.uint8)), soft_1x)

            mask_final = refine_mask_corners_and_smooth(soft_1x, smoothing, corner_style, preserve_lineart=is_flat_bg, upscaled_input=(scale > 1.25))
            ss_scale = float(mask_final.shape[0]) / max(float(h), 1.0)
            final_min_area = max(min_area, int(min_area * ss_scale)) if (is_thin_dominant or np.any(thin_core)) else max(min_area, int(min_area * ss_scale * ss_scale))
            mask_final = remove_small_components(mask_final, final_min_area)
            if int(np.sum(mask_final > 0)) < min_area:
                continue
            final_h, final_w = mask_final.shape[:2]
            layer_file = os.path.join(output_dir, f"layer_{item['idx']}.png")
            cv2.imwrite(layer_file, 255 - mask_final)
            exported_layers.append({"file": layer_file, "color": item["color"], "area": item["area"]})
        exported_layers.reverse()
        layers = exported_layers

    return {
        "width": int(final_w),
        "height": int(final_h),
        "original_width": int(orig_w),
        "original_height": int(orig_h),
        "auto_upscaled": bool(auto_upscaled),
        "upscale_factor": round(scale, 2),
        "mode": "color_stroke" if no_fill else "color_vector",
        "layers": layers,
    }


if __name__ == "__main__":
    if len(sys.argv) < 4:
        print(json.dumps({"error": "Usage: preprocess_opencv.py <input> <output> <options_json>"}))
        sys.exit(1)

    in_path = sys.argv[1]
    out_path = sys.argv[2]
    opts = json.loads(sys.argv[3])
    if opts.get("vector_mode") in ("color_vector", "color_stroke"):
        meta = preprocess_color_layers(in_path, out_path, opts)
    else:
        meta = preprocess_image(in_path, out_path, opts)
    print(json.dumps(meta))
