"""Single-stroke centerline skeletonization, geometric shape snapping (circles, round rects, rects, stars), and corner-safe cubic Bezier tracer (fill='none')."""
import math
import cv2
import numpy as np

KAPPA = 0.5522847498


def zhang_suen_thinning(binary_mask: np.ndarray) -> np.ndarray:
    """Fast vectorized Zhang-Suen skeletonization on a binary mask (255 = foreground, 0 = bg)."""
    img = (binary_mask > 0).astype(np.uint8)
    img = np.pad(img, 1, mode='constant', constant_values=0)

    changing = True
    iters = 0
    while changing and iters < 200:
        changing = False
        iters += 1
        for step in (0, 1):
            p2 = img[:-2, 1:-1]
            p3 = img[:-2, 2:]
            p4 = img[1:-1, 2:]
            p5 = img[2:, 2:]
            p6 = img[2:, 1:-1]
            p7 = img[2:, :-2]
            p8 = img[1:-1, :-2]
            p9 = img[:-2, :-2]
            center = img[1:-1, 1:-1]

            neighbors_sum = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9
            transitions = (
                ((p2 == 0) & (p3 == 1)).astype(np.uint8)
                + ((p3 == 0) & (p4 == 1)).astype(np.uint8)
                + ((p4 == 0) & (p5 == 1)).astype(np.uint8)
                + ((p5 == 0) & (p6 == 1)).astype(np.uint8)
                + ((p6 == 0) & (p7 == 1)).astype(np.uint8)
                + ((p7 == 0) & (p8 == 1)).astype(np.uint8)
                + ((p8 == 0) & (p9 == 1)).astype(np.uint8)
                + ((p9 == 0) & (p2 == 1)).astype(np.uint8)
            )

            if step == 0:
                cond3 = (p2 * p4 * p6) == 0
                cond4 = (p4 * p6 * p8) == 0
            else:
                cond3 = (p2 * p4 * p8) == 0
                cond4 = (p2 * p6 * p8) == 0

            to_delete = (
                (center == 1)
                & (neighbors_sum >= 2)
                & (neighbors_sum <= 6)
                & (transitions == 1)
                & cond3
                & cond4
            )
            if np.any(to_delete):
                img[1:-1, 1:-1][to_delete] = 0
                changing = True

    return (img[1:-1, 1:-1] * 255).astype(np.uint8)


def extract_skeleton_polylines(skel: np.ndarray, min_len: int = 3) -> list[tuple[list[tuple[float, float]], bool]]:
    """Trace 8-connected skeleton pixels with tangent-continuing junction traversal so crossing shapes stay unbroken."""
    ys, xs = np.where(skel > 0)
    if len(ys) == 0:
        return []

    active = set(zip(ys.tolist(), xs.tolist()))
    offsets = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]

    def neighbors(pt):
        r, c = pt
        return [(r + dr, c + dc) for dr, dc in offsets if (r + dr, c + dc) in active]

    deg = {pt: len(neighbors(pt)) for pt in active}
    visited_edges = set()
    polylines = []

    def edge_key(a, b):
        return (a, b) if a <= b else (b, a)

    def pick_best_continuation(chain, curr, candidates):
        """When hitting a junction, pick the unvisited branch most collinear with incoming direction."""
        if not candidates:
            return None
        if len(candidates) == 1:
            return candidates[0]
        if len(chain) >= 12:
            back = chain[-min(len(chain), 14)]
            front = chain[-4]
        else:
            back = chain[-min(len(chain), 8)]
            front = curr
        vx, vy = front[1] - back[1], front[0] - back[0]
        vn = math.hypot(vx, vy)
        if vn < 1e-5:
            return candidates[0]
        vx /= vn
        vy /= vn

        best_cand = None
        best_dot = 0.55  # Allow 45-deg pixel grid diagonal steps along curves/bars while blocking >= 60-deg side T-junctions
        # If two other neighbors at `curr` form a collinear through-bar and incoming direction is a side T-stem, stop here!
        prev_pt = chain[-2] if len(chain) >= 2 else None
        all_nbrs = [nb for nb in neighbors(curr) if nb != prev_pt]
        if len(all_nbrs) >= 2:
            for i_a in range(len(all_nbrs)):
                na = all_nbrs[i_a]
                ax, ay = na[1] - curr[1], na[0] - curr[0]
                la = math.hypot(ax, ay) or 1.0
                ax /= la
                ay /= la
                for i_b in range(i_a + 1, len(all_nbrs)):
                    nb = all_nbrs[i_b]
                    bx, by = nb[1] - curr[1], nb[0] - curr[0]
                    lb = math.hypot(bx, by) or 1.0
                    bx /= lb
                    by /= lb
                    if (ax * bx + ay * by) <= -0.78:
                        # (na, nb) is a straight/smooth through-stroke; if incoming is a side stem/fillet, stop!
                        if max(abs(vx * ax + vy * ay), abs(vx * bx + vy * by)) < 0.60:
                            return None
        for cand in candidates:
            cx, cy = cand[1] - curr[1], cand[0] - curr[0]
            cn = math.hypot(cx, cy)
            if cn < 1e-5:
                continue
            dot = (vx * cx + vy * cy) / cn
            if dot > best_dot:
                best_dot = dot
                best_cand = cand
        return best_cand

    def trace_from(start, nxt):
        ek = edge_key(start, nxt)
        if ek in visited_edges:
            return
        visited_edges.add(ek)
        chain = [start, nxt]
        prev, curr = start, nxt

        while True:
            unvisited = [n for n in neighbors(curr) if n != prev and edge_key(curr, n) not in visited_edges]
            if not unvisited:
                break
            if deg.get(curr, 0) == 2:
                n = unvisited[0]
            else:
                n = pick_best_continuation(chain, curr, unvisited)
                if n is None:
                    break
            visited_edges.add(edge_key(curr, n))
            chain.append(n)
            prev, curr = curr, n
            if curr == start and len(chain) > 4:
                break

        if len(chain) < min_len:
            return
        if len(chain) <= 4 and (deg.get(chain[0], 0) == 1 or deg.get(chain[-1], 0) == 1) and (deg.get(chain[0], 0) > 2 or deg.get(chain[-1], 0) > 2):
            return

        closed = len(chain) > 5 and math.hypot(chain[0][0] - chain[-1][0], chain[0][1] - chain[-1][1]) <= 2.8
        pts = [(float(c), float(r)) for (r, c) in chain]
        # Erase 3-4px Zhang-Suen Y-junction dents on smooth/straight through-strokes (circles & straight bars)
        n_c = len(pts)
        if n_c >= 10:
            junc_indices = [
                idx for idx in range(n_c)
                if deg.get(chain[idx], 0) > 2 and (closed or (4 <= idx <= n_c - 5))
            ]
            for j_idx in junc_indices:
                p_lo = pts[(j_idx - 4) % n_c]
                p_mid = pts[j_idx]
                p_hi = pts[(j_idx + 4) % n_c]
                v1x, v1y = p_mid[0] - p_lo[0], p_mid[1] - p_lo[1]
                v2x, v2y = p_hi[0] - p_mid[0], p_hi[1] - p_mid[1]
                l1, l2 = math.hypot(v1x, v1y), math.hypot(v2x, v2y)
                if l1 > 1e-4 and l2 > 1e-4 and ((v1x * v2x + v1y * v2y) / (l1 * l2)) >= 0.64:
                    for off in range(-3, 4):
                        t = (off + 4) / 8.0
                        pts[(j_idx + off) % n_c] = (
                            p_lo[0] + t * (p_hi[0] - p_lo[0]),
                            p_lo[1] + t * (p_hi[1] - p_lo[1]),
                        )
        polylines.append((pts, closed))

    # 1. Start from endpoints first, then collinear through-arms at junctions, then remaining branches, then isolated loops
    for start in [pt for pt, d in deg.items() if d == 1]:
        for nxt in neighbors(start):
            trace_from(start, nxt)

    for start in [pt for pt, d in deg.items() if d > 2]:
        nbrs = neighbors(start)
        # Prioritize collinear opposite pairs so circles and straight bars trace unbroken before side T-stems
        scored_nbrs = []
        for n_a in nbrs:
            va_x, va_y = n_a[1] - start[1], n_a[0] - start[0]
            la = math.hypot(va_x, va_y) or 1.0
            best_opp = 1.0
            for n_b in nbrs:
                if n_b == n_a:
                    continue
                vb_x, vb_y = n_b[1] - start[1], n_b[0] - start[0]
                lb = math.hypot(vb_x, vb_y) or 1.0
                dot = (va_x * vb_x + va_y * vb_y) / (la * lb)
                if dot < best_opp:
                    best_opp = dot
            scored_nbrs.append((best_opp, n_a))
        scored_nbrs.sort(key=lambda item: item[0])
        for _, nxt in scored_nbrs:
            trace_from(start, nxt)

    for start in list(active):
        for nxt in neighbors(start):
            trace_from(start, nxt)

    return polylines


def merge_connected_polylines(polylines: list[tuple[list[tuple[float, float]], bool]], max_gap: float = 10.0):
    """Merge nearby open endpoints into continuous strokes and seal near-closed loops."""
    closed_list = [p for p in polylines if p[1]]
    open_list = sorted([list(p[0]) for p in polylines if not p[1]], key=len, reverse=True)

    merged = True
    while merged and len(open_list) > 1:
        merged = False
        for i in range(len(open_list)):
            if open_list[i] is None:
                continue
            a = open_list[i]
            best_j = -1
            best_mode = None
            best_dist = max_gap

            for j in range(i + 1, len(open_list)):
                b = open_list[j]
                if b is None:
                    continue
                candidates = [
                    ('end_start', math.hypot(a[-1][0] - b[0][0], a[-1][1] - b[0][1])),
                    ('end_end', math.hypot(a[-1][0] - b[-1][0], a[-1][1] - b[-1][1])),
                    ('start_end', math.hypot(a[0][0] - b[-1][0], a[0][1] - b[-1][1])),
                    ('start_start', math.hypot(a[0][0] - b[0][0], a[0][1] - b[0][1])),
                ]
                for mode, d in candidates:
                    if d <= best_dist:
                        best_dist = d
                        best_j = j
                        best_mode = mode

            if best_j >= 0:
                b = open_list[best_j]
                if best_mode == 'end_start':
                    cand = a + b[1:]
                elif best_mode == 'end_end':
                    cand = a + list(reversed(b))[1:]
                elif best_mode == 'start_end':
                    cand = b + a[1:]
                else:
                    cand = list(reversed(b)) + a[1:]

                # Prevent folding back onto itself or welding orthogonal T-junctions (keep ring/bars/handle separate)
                splice_idx = len(a) - 1 if best_mode.startswith('end') else len(b) - 1
                if 2 <= splice_idx <= len(cand) - 3:
                    p_pre = cand[max(0, splice_idx - 4)]
                    p_mid = cand[splice_idx]
                    p_post = cand[min(len(cand) - 1, splice_idx + 4)]
                    v1x, v1y = p_mid[0] - p_pre[0], p_mid[1] - p_pre[1]
                    v2x, v2y = p_post[0] - p_mid[0], p_post[1] - p_mid[1]
                    n1, n2 = math.hypot(v1x, v1y), math.hypot(v2x, v2y)
                    min_cos = 0.30 if best_dist > 1.8 else -0.35
                    if n1 > 1e-5 and n2 > 1e-5 and ((v1x * v2x + v1y * v2y) / (n1 * n2)) < min_cos:
                        continue

                open_list[i] = cand
                open_list[best_j] = None
                merged = True

        open_list = [p for p in open_list if p is not None]

    result = list(closed_list)
    for pts in open_list:
        if len(pts) >= 3:
            end_gap = math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1])
            is_closed = len(pts) > 8 and end_gap <= max(max_gap, 3.8)
            result.append((pts, is_closed))
    return result


def _vertex_angle_deg(p_prev, p_curr, p_next) -> float:
    v1x, v1y = p_prev[0] - p_curr[0], p_prev[1] - p_curr[1]
    v2x, v2y = p_next[0] - p_curr[0], p_next[1] - p_curr[1]
    n1 = math.hypot(v1x, v1y)
    n2 = math.hypot(v2x, v2y)
    if n1 < 1e-5 or n2 < 1e-5:
        return 180.0
    cos_a = max(-1.0, min(1.0, (v1x * v2x + v1y * v2y) / (n1 * n2)))
    return math.degrees(math.acos(cos_a))


def try_fit_circle_or_ellipse(pts: list[tuple[float, float]]) -> str | None:
    """Detect circles, ellipses, and small round dots and emit exact 4-segment cubic Bezier SVG paths."""
    if len(pts) < 6:
        return None
    arr = np.array(pts, dtype=np.float32)
    area = cv2.contourArea(arr)
    perim = cv2.arcLength(arr, True)
    if area < 8 or perim < 10:
        return None

    # Circle test via enclosing circle
    (cx, cy), radius = cv2.minEnclosingCircle(arr)
    if radius < 1.8:
        return None
    dists = np.sqrt((arr[:, 0] - cx) ** 2 + (arr[:, 1] - cy) ** 2)
    mean_r = float(np.mean(dists))
    rel_err = float(np.mean(np.abs(dists - mean_r))) / max(mean_r, 1e-5)
    max_rel_err = float(np.max(np.abs(dists - mean_r))) / max(mean_r, 1e-5)
    circularity = (4.0 * math.pi * area) / (perim * perim)

    # Small raster dots (< 12px) have slightly coarser pixel circularity; still snap to smooth circle, never square!
    is_small_dot = radius < 8.0 and rel_err < 0.14 and circularity > 0.65
    if is_small_dot or (rel_err < 0.045 and max_rel_err < 0.12 and circularity > 0.80):
        r = mean_r
        k = r * KAPPA
        return (
            f"M {cx:.2f} {(cy - r):.2f} "
            f"C {(cx + k):.2f} {(cy - r):.2f} {(cx + r):.2f} {(cy - k):.2f} {(cx + r):.2f} {cy:.2f} "
            f"C {(cx + r):.2f} {(cy + k):.2f} {(cx + k):.2f} {(cy + r):.2f} {cx:.2f} {(cy + r):.2f} "
            f"C {(cx - k):.2f} {(cy + r):.2f} {(cx - r):.2f} {(cy + k):.2f} {(cx - r):.2f} {cy:.2f} "
            f"C {(cx - r):.2f} {(cy - k):.2f} {(cx - k):.2f} {(cy - r):.2f} {cx:.2f} {(cy - r):.2f} Z"
        )

    # Ellipse test
    try:
        (ecx, ecy), (w_ax, h_ax), angle_deg = cv2.fitEllipse(arr)
        rx, ry = w_ax * 0.5, h_ax * 0.5
        if rx > 6 and ry > 6 and max(rx / ry, ry / rx) < 4.0:
            rad = math.radians(angle_deg)
            cos_a, sin_a = math.cos(rad), math.sin(rad)
            dx = arr[:, 0] - ecx
            dy = arr[:, 1] - ecy
            ux = dx * cos_a + dy * sin_a
            uy = -dx * sin_a + dy * cos_a
            ell_vals = np.sqrt((ux / rx) ** 2 + (uy / ry) ** 2)
            ell_err = float(np.mean(np.abs(ell_vals - 1.0)))
            ell_max = float(np.max(np.abs(ell_vals - 1.0)))
            if ell_err < 0.035 and ell_max < 0.095 and abs(area - math.pi * rx * ry) / (math.pi * rx * ry) < 0.12:
                def rot(lx, ly):
                    return (ecx + lx * cos_a - ly * sin_a, ecy + lx * sin_a + ly * cos_a)

                kx, ky = rx * KAPPA, ry * KAPPA
                p0 = rot(0, -ry)
                c01, c02, p1 = rot(kx, -ry), rot(rx, -ky), rot(rx, 0)
                c11, c12, p2 = rot(rx, ky), rot(kx, ry), rot(0, ry)
                c21, c22, p3 = rot(-kx, ry), rot(-rx, ky), rot(-rx, 0)
                c31, c32, p4 = rot(-rx, -ky), rot(-kx, -ry), p0
                return (
                    f"M {p0[0]:.2f} {p0[1]:.2f} "
                    f"C {c01[0]:.2f} {c01[1]:.2f} {c02[0]:.2f} {c02[1]:.2f} {p1[0]:.2f} {p1[1]:.2f} "
                    f"C {c11[0]:.2f} {c11[1]:.2f} {c12[0]:.2f} {c12[1]:.2f} {p2[0]:.2f} {p2[1]:.2f} "
                    f"C {c21[0]:.2f} {c21[1]:.2f} {c22[0]:.2f} {c22[1]:.2f} {p3[0]:.2f} {p3[1]:.2f} "
                    f"C {c31[0]:.2f} {c31[1]:.2f} {c32[0]:.2f} {c32[1]:.2f} {p4[0]:.2f} {p4[1]:.2f} Z"
                )
    except Exception:
        pass
    return None


def try_fit_rectangle_or_roundrect(pts: list[tuple[float, float]]) -> str | None:
    """Detect true rectangles and rounded rectangles while strictly rejecting concave letters (E, N, R, B) and tiny dots."""
    if len(pts) < 8:
        return None
    arr = np.array(pts, dtype=np.float32)
    area = cv2.contourArea(arr)
    if area < 260:
        return None

    (cx, cy), (bw, bh), angle_deg = cv2.minAreaRect(arr)
    if bw < 16 or bh < 16:
        return None
    rect_area = bw * bh
    fill_ratio = area / rect_area
    if fill_ratio < 0.82 or fill_ratio > 1.04:
        return None

    # Transform contour points into rect-local coordinates [-bw/2..bw/2, -bh/2..bh/2]
    rad = math.radians(angle_deg)
    cos_a, sin_a = math.cos(rad), math.sin(rad)
    dx = arr[:, 0] - cx
    dy = arr[:, 1] - cy
    lx = dx * cos_a + dy * sin_a
    ly = -dx * sin_a + dy * cos_a

    hw, hh = bw * 0.5, bh * 0.5
    # Distance to nearest side of the rectangle across ALL points
    dist_side = np.minimum(np.abs(np.abs(lx) - hw), np.abs(np.abs(ly) - hh))

    # Measure true corner radius from distance of the 4 box corners to nearest contour point
    box_corners = [(-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh)]
    corner_gaps = []
    for bx, by in box_corners:
        d_corner = np.sqrt((lx - bx) ** 2 + (ly - by) ** 2)
        corner_gaps.append(float(np.min(d_corner)))
    median_gap = float(np.median(corner_gaps))

    if median_gap <= 2.3:
        # Strict check across 99%+ of ALL points AND bounded max corner error so notched/scalloped borders NEVER collapse!
        if (
            fill_ratio < 0.91
            or float(np.percentile(dist_side, 99)) > max(4.2, min(bw, bh) * 0.04)
            or float(np.max(dist_side)) > max(7.0, min(bw, bh) * 0.05)
        ):
            return None
        r = 0.0
    else:
        est_r = min(min(hw, hh) * 0.95, median_gap / 0.41421356)
        cx_in = np.maximum(0.0, np.abs(lx) - (hw - est_r))
        cy_in = np.maximum(0.0, np.abs(ly) - (hh - est_r))
        # Exact signed distance from every contour point to the rounded-rectangle boundary
        outside_dist = np.sqrt(cx_in ** 2 + cy_in ** 2) - est_r
        in_corner = (np.abs(lx) > hw - est_r) & (np.abs(ly) > hh - est_r)
        all_rr_dist = np.where(in_corner, np.abs(outside_dist), dist_side)
        if (
            float(np.percentile(all_rr_dist, 99)) > max(4.5, min(bw, bh) * 0.045)
            or float(np.max(all_rr_dist)) > max(7.0, min(bw, bh) * 0.05)
        ):
            return None
        r = est_r

    # Reject concave-cornered frames (e.g. inverted-scallop corner borders) even at 2400px+ Ultra HD resolution
    try:
        cnt_int = np.round(arr).astype(np.int32).reshape(-1, 1, 2)
        hull_idx = cv2.convexHull(cnt_int, returnPoints=False)
        defects = cv2.convexityDefects(cnt_int, hull_idx)
        if defects is not None:
            max_defect = float(np.max(defects.reshape(-1, 4)[:, 3])) / 256.0
            if max_defect > 2.6:
                return None
    except Exception:
        pass

    def to_world(px, py):
        return (cx + px * cos_a - py * sin_a, cy + px * sin_a + py * cos_a)

    if r < 2.2:
        corners = [to_world(-hw, -hh), to_world(hw, -hh), to_world(hw, hh), to_world(-hw, hh)]
        return (
            f"M {corners[0][0]:.2f} {corners[0][1]:.2f} "
            f"L {corners[1][0]:.2f} {corners[1][1]:.2f} "
            f"L {corners[2][0]:.2f} {corners[2][1]:.2f} "
            f"L {corners[3][0]:.2f} {corners[3][1]:.2f} Z"
        )

    k = r * KAPPA
    # 8-segment rounded rectangle with exact Bezier corner arcs
    p0 = to_world(-hw + r, -hh)
    p1 = to_world(hw - r, -hh)
    c1a, c1b, p2 = to_world(hw - r + k, -hh), to_world(hw, -hh + r - k), to_world(hw, -hh + r)
    p3 = to_world(hw, hh - r)
    c3a, c3b, p4 = to_world(hw, hh - r + k), to_world(hw - r + k, hh), to_world(hw - r, hh)
    p5 = to_world(-hw + r, hh)
    c5a, c5b, p6 = to_world(-hw + r - k, hh), to_world(-hw, hh - r + k), to_world(-hw, hh - r)
    p7 = to_world(-hw, -hh + r)
    c7a, c7b = to_world(-hw, -hh + r - k), to_world(-hw + r - k, -hh)

    return (
        f"M {p0[0]:.2f} {p0[1]:.2f} "
        f"L {p1[0]:.2f} {p1[1]:.2f} "
        f"C {c1a[0]:.2f} {c1a[1]:.2f} {c1b[0]:.2f} {c1b[1]:.2f} {p2[0]:.2f} {p2[1]:.2f} "
        f"L {p3[0]:.2f} {p3[1]:.2f} "
        f"C {c3a[0]:.2f} {c3a[1]:.2f} {c3b[0]:.2f} {c3b[1]:.2f} {p4[0]:.2f} {p4[1]:.2f} "
        f"L {p5[0]:.2f} {p5[1]:.2f} "
        f"C {c5a[0]:.2f} {c5a[1]:.2f} {c5b[0]:.2f} {c5b[1]:.2f} {p6[0]:.2f} {p6[1]:.2f} "
        f"L {p7[0]:.2f} {p7[1]:.2f} "
        f"C {c7a[0]:.2f} {c7a[1]:.2f} {c7b[0]:.2f} {c7b[1]:.2f} {p0[0]:.2f} {p0[1]:.2f} Z"
    )


def try_fit_star_or_polygon(pts: list[tuple[float, float]]) -> str | None:
    """Detect true stars and crisp geometric polygons without wiping out serrated leaves (e.g. Birch) or tiny dots."""
    if len(pts) < 8:
        return None
    arr = np.array(pts, dtype=np.float32).reshape(-1, 1, 2)
    area = cv2.contourArea(arr)
    perim = cv2.arcLength(arr, True)
    if perim < 28 or area < 60:
        return None

    circularity = (4.0 * math.pi * area) / (perim * perim)
    if circularity < 0.22:
        return None

    # Scale epsilon cleanly with star/polygon perimeter so 2400px Ultra-HD stars collapse tiny 2-3px bumps to exact vertices
    eps_poly = min(max(2.4, perim * 0.016), max(1.4, perim * 0.009))
    approx = cv2.approxPolyDP(arr, eps_poly, True).reshape(-1, 2).tolist()
    if len(approx) < 3 or len(approx) > 16:
        return None

    # Collapse tiny micro-bevel steps at sharp polygon corners (e.g. pixelated inner arrow corners)
    min_edge = max(4.5, perim * 0.014)
    changed = True
    while changed and len(approx) > 3:
        changed = False
        for idx in range(len(approx)):
            p_a = approx[idx]
            p_b = approx[(idx + 1) % len(approx)]
            if math.hypot(p_b[0] - p_a[0], p_b[1] - p_a[1]) < min_edge:
                mid = [0.5 * (p_a[0] + p_b[0]), 0.5 * (p_a[1] + p_b[1])]
                nxt_idx = (idx + 1) % len(approx)
                approx[idx] = mid
                approx.pop(nxt_idx)
                changed = True
                break

    if len(approx) < 3 or len(approx) > 12:
        return None

    poly_arr = np.array(approx, dtype=np.float32).reshape(-1, 1, 2)
    max_dev = 0.0
    for p in pts[::max(1, len(pts) // 80)]:
        d = abs(cv2.pointPolygonTest(poly_arr, (float(p[0]), float(p[1])), True))
        if d > max_dev:
            max_dev = d

    if max_dev > max(2.2, perim * 0.015):
        return None

    # Require ALL corners to be crisp angular vertices (rounded shapes have obtuse curve points!)
    sharp_corners = 0
    n = len(approx)
    for i in range(n):
        ang = _vertex_angle_deg(approx[(i - 1) % n], approx[i], approx[(i + 1) % n])
        if ang < 136.0:
            sharp_corners += 1

    if sharp_corners == n and n <= 10:
        parts = [f"M {approx[0][0]:.2f} {approx[0][1]:.2f}"]
        for p in approx[1:]:
            parts.append(f"L {p[0]:.2f} {p[1]:.2f}")
        parts.append("Z")
        return " ".join(parts)
    return None


def _fit_4point_sparkle_params(pts: list[tuple[float, float]]) -> tuple[float, float, float, float, float, float] | None:
    """Fit a symmetric 4-pointed concave sparkle star (✦) and return (cx, cy, theta0, Rx, Ry, c_frac) if verified."""
    if len(pts) < 12:
        return None
    arr = np.array(pts, dtype=np.float64)
    arr32 = arr.astype(np.float32).reshape(-1, 1, 2)
    area = cv2.contourArea(arr32)
    perim = cv2.arcLength(arr32, True)
    if area < 30.0 or perim < 22.0:
        return None

    m = cv2.moments(arr32)
    if abs(m["m00"]) > 1e-5:
        cx, cy = m["m10"] / m["m00"], m["m01"] / m["m00"]
    else:
        cx, cy = float(np.mean(arr[:, 0])), float(np.mean(arr[:, 1]))

    dx = arr[:, 0] - cx
    dy = arr[:, 1] - cy
    radii = np.hypot(dx, dy)
    angles = np.arctan2(dy, dx)
    max_idx = int(np.argmax(radii))
    if radii[max_idx] < 4.5:
        return None
    theta0 = float(angles[max_idx])

    def ang_diff(a, b):
        return abs((a - b + math.pi) % (2.0 * math.pi) - math.pi)

    sector = math.radians(18.0)
    r_tips = []
    for k in range(4):
        ta = theta0 + k * (math.pi * 0.5)
        mask_k = np.array([ang_diff(float(a), ta) <= sector for a in angles])
        if not np.any(mask_k):
            return None
        r_tips.append(float(np.max(radii[mask_k])))

    r_vals = []
    for k in range(4):
        va = theta0 + (k + 0.5) * (math.pi * 0.5)
        mask_v = np.array([ang_diff(float(a), va) <= sector for a in angles])
        if not np.any(mask_v):
            return None
        r_vals.append(float(np.min(radii[mask_v])))

    min_tip, max_tip = min(r_tips), max(r_tips)
    min_val, max_val = min(r_vals), max(r_vals)
    if max_tip < 4.5 or (min_tip / max_tip) < 0.56:
        return None
    if max_val <= 1.0 or (min_val / max_val) < 0.52:
        return None

    Rx = 0.5 * (r_tips[0] + r_tips[2])
    Ry = 0.5 * (r_tips[1] + r_tips[3])
    mean_tip = 0.5 * (Rx + Ry)
    mean_val = float(np.mean(r_vals))
    w_ratio = mean_val / max(mean_tip, 1e-5)
    # Must be genuinely concave (waist distinctly inside straight diamond chord 0.707*R)
    if not (0.14 <= w_ratio <= 0.60):
        return None
    for k in range(4):
        if r_vals[k] >= 0.65 * min(r_tips[k], r_tips[(k + 1) % 4]):
            return None

    c_frac = max(0.0, min(0.75, (w_ratio / 1.41421356 - 0.125) / 0.375))

    # Build candidate 4-segment star & verify tight Hausdorff-style fit to contour points
    ux, uy = math.cos(theta0), math.sin(theta0)
    vx, vy = -uy, ux
    tips = [
        (cx + ux * Rx, cy + uy * Rx),
        (cx + vx * Ry, cy + vy * Ry),
        (cx - ux * Rx, cy - uy * Rx),
        (cx - vx * Ry, cy - vy * Ry),
    ]
    sample_pts = []
    for k in range(4):
        p0 = tips[k]
        p3 = tips[(k + 1) % 4]
        c1 = (cx + (p0[0] - cx) * c_frac, cy + (p0[1] - cy) * c_frac)
        c2 = (cx + (p3[0] - cx) * c_frac, cy + (p3[1] - cy) * c_frac)
        for s in range(16):
            t = s / 16.0
            mt = 1.0 - t
            sx = mt**3 * p0[0] + 3 * mt**2 * t * c1[0] + 3 * mt * t**2 * c2[0] + t**3 * p3[0]
            sy = mt**3 * p0[1] + 3 * mt**2 * t * c1[1] + 3 * mt * t**2 * c2[1] + t**3 * p3[1]
            sample_pts.append((sx, sy))

    cand_arr = np.array(sample_pts, dtype=np.float64)
    diffs = arr[:, None, :] - cand_arr[None, :, :]
    min_dists = np.sqrt(np.min(diffs[:, :, 0] ** 2 + diffs[:, :, 1] ** 2, axis=1))
    mean_err = float(np.mean(min_dists))
    p95_err = float(np.percentile(min_dists, 95))
    if mean_err > max(1.9, mean_tip * 0.085) or p95_err > max(3.6, mean_tip * 0.15):
        return None

    return (cx, cy, theta0, Rx, Ry, c_frac)


def _emit_4point_sparkle_svg(cx: float, cy: float, theta0: float, Rx: float, Ry: float, c_frac: float) -> str:
    ux, uy = math.cos(theta0), math.sin(theta0)
    vx, vy = -uy, ux
    tips = [
        (cx + ux * Rx, cy + uy * Rx),
        (cx + vx * Ry, cy + vy * Ry),
        (cx - ux * Rx, cy - uy * Rx),
        (cx - vx * Ry, cy - vy * Ry),
    ]
    parts = [f"M {tips[0][0]:.2f} {tips[0][1]:.2f}"]
    for k in range(4):
        p0 = tips[k]
        p3 = tips[(k + 1) % 4]
        c1 = (cx + (p0[0] - cx) * c_frac, cy + (p0[1] - cy) * c_frac)
        c2 = (cx + (p3[0] - cx) * c_frac, cy + (p3[1] - cy) * c_frac)
        parts.append(f"C {c1[0]:.2f} {c1[1]:.2f} {c2[0]:.2f} {c2[1]:.2f} {p3[0]:.2f} {p3[1]:.2f}")
    parts.append("Z")
    return " ".join(parts)


def try_fit_4point_sparkle_star(pts: list[tuple[float, float]]) -> str | None:
    """Detect and emit a crisp 4-pointed concave sparkle star (✦) using exact sharp-tipped Bezier arcs."""
    res = _fit_4point_sparkle_params(pts)
    if not res:
        return None
    return _emit_4point_sparkle_svg(*res)


def _emit_circular_arc_svg(cx: float, cy: float, R: float, th0: float, total_sweep: float) -> str:
    """Emit exact SVG cubic Bezier circular arc segments for center (cx, cy), radius R, start angle th0, sweep total_sweep."""
    n_segs = max(1, min(4, int(math.ceil(abs(total_sweep) / (math.pi * 0.5)))))
    seg_dt = total_sweep / n_segs
    k_tan = (4.0 / 3.0) * math.tan(abs(seg_dt) * 0.25) * R
    sign_dt = 1.0 if seg_dt >= 0.0 else -1.0

    p_start = (cx + R * math.cos(th0), cy + R * math.sin(th0))
    parts = [f"M {p_start[0]:.2f} {p_start[1]:.2f}"]
    for s in range(n_segs):
        a1 = th0 + s * seg_dt
        a2 = th0 + (s + 1) * seg_dt
        tx1, ty1 = -math.sin(a1) * sign_dt, math.cos(a1) * sign_dt
        tx2, ty2 = -math.sin(a2) * sign_dt, math.cos(a2) * sign_dt
        c1 = (cx + R * math.cos(a1) + tx1 * k_tan, cy + R * math.sin(a1) + ty1 * k_tan)
        c2 = (cx + R * math.cos(a2) - tx2 * k_tan, cy + R * math.sin(a2) - ty2 * k_tan)
        p2 = (cx + R * math.cos(a2), cy + R * math.sin(a2))
        parts.append(f"C {c1[0]:.2f} {c1[1]:.2f} {c2[0]:.2f} {c2[1]:.2f} {p2[0]:.2f} {p2[1]:.2f}")
    return " ".join(parts)


def _try_fit_open_circular_arc(pts: list[tuple[float, float]]) -> tuple[str, tuple[float, float, float]] | None:
    """Fit smooth open circular arcs (e.g., lens rings, semi-circular node caps) and return (svg_d, (cx, cy, R))."""
    if len(pts) < 6:
        return None
    arr = np.array(pts, dtype=np.float64)
    arc = float(cv2.arcLength(arr.astype(np.float32), False))
    if arc < 10.0:
        return None

    # Solve algebraic circle least-squares: x^2 + y^2 = A*x + B*y + C
    M = np.column_stack([arr[:, 0], arr[:, 1], np.ones(len(arr), dtype=np.float64)])
    rhs = arr[:, 0] ** 2 + arr[:, 1] ** 2
    try:
        coef, _, _, _ = np.linalg.lstsq(M, rhs, rcond=None)
    except Exception:
        return None
    cx, cy = 0.5 * coef[0], 0.5 * coef[1]
    r2 = cx * cx + cy * cy + coef[2]
    if r2 <= 9.0:
        return None
    R = math.sqrt(r2)
    if R < 3.5 or R > 2000.0:
        return None

    dists = np.hypot(arr[:, 0] - cx, arr[:, 1] - cy)
    errs = np.abs(dists - R)
    mean_err = float(np.mean(errs))
    p90_err = float(np.percentile(errs, 90))
    max_err = float(np.max(errs))
    # Allow slight T-junction end pull (<= 3.4px) on large circles when 90% of arc lies tightly on circle
    if R >= 25.0 and len(pts) >= 24:
        mean_lim = max(0.80, min(1.30, R * 0.011))
        max_lim = max(3.40, R * 0.032)
        if mean_err > mean_lim or p90_err > max(1.35, R * 0.015) or max_err > max_lim:
            return None
    else:
        if mean_err > max(0.65, min(1.30, R * 0.011)) or max_err > max(1.25, min(2.35, R * 0.024)):
            return None

    # Check angular monotonicity & sweep along the fitted circle so corners/zigzags/handles never match
    angles = np.arctan2(arr[:, 1] - cy, arr[:, 0] - cx)
    dtheta = (np.diff(angles) + math.pi) % (2.0 * math.pi) - math.pi
    total_sweep = float(np.sum(dtheta))
    abs_sweep = abs(total_sweep)
    abs_sum = float(np.sum(np.abs(dtheta)))
    min_sweep = math.radians(82.0) if R < 45.0 else math.radians(52.0)
    if abs_sweep < min_sweep or abs_sweep > math.radians(352.0):
        return None
    if abs_sum < 1e-5 or (abs_sweep / abs_sum) < 0.93:
        return None
    arc_expected = R * abs_sweep
    if not (0.86 <= arc / max(arc_expected, 1e-5) <= 1.15):
        return None

    # Reject small angular polylines (e.g., short U-caps with crisp 90-deg bends)
    if R < 18.0 and len(pts) >= 9:
        step = max(2, len(pts) // 6)
        for k in range(step, len(pts) - step):
            if _vertex_angle_deg(pts[k - step], pts[k], pts[k + step]) < 105.0:
                return None

    d_str = _emit_circular_arc_svg(cx, cy, R, float(angles[0]), total_sweep)
    return (d_str, (cx, cy, R))


def _try_snap_arc_to_fitted_circle(
    pts: list[tuple[float, float]],
    fitted_circles: list[tuple[float, float, float]],
) -> str | None:
    """Snap short broken circular sub-segments (e.g. inner ring spans between bar columns) cleanly onto an existing fitted circle."""
    if len(pts) < 4 or not fitted_circles:
        return None
    arr = np.array(pts, dtype=np.float64)
    arc = float(cv2.arcLength(arr.astype(np.float32), False))
    if arc < 7.0:
        return None
    for cx, cy, R in fitted_circles:
        if R < 24.0:
            continue
        dists = np.hypot(arr[:, 0] - cx, arr[:, 1] - cy)
        errs = np.abs(dists - R)
        if float(np.max(errs)) > max(3.2, R * 0.028) or float(np.mean(errs)) > max(1.6, R * 0.015):
            continue
        angles = np.arctan2(arr[:, 1] - cy, arr[:, 0] - cx)
        dtheta = (np.diff(angles) + math.pi) % (2.0 * math.pi) - math.pi
        total_sweep = float(np.sum(dtheta))
        abs_sweep = abs(total_sweep)
        abs_sum = float(np.sum(np.abs(dtheta)))
        if abs_sweep < math.radians(5.0) or abs_sweep > math.radians(352.0):
            continue
        if abs_sum < 1e-5 or (abs_sweep / abs_sum) < 0.90:
            continue
        if not (0.80 <= arc / max(R * abs_sweep, 1e-5) <= 1.24):
            continue
        return _emit_circular_arc_svg(cx, cy, R, float(angles[0]), total_sweep)
    return None


def _smooth_polyline_points(pts: list[tuple[float, float]], closed: bool, passes: int = 3) -> list[tuple[float, float]]:
    """Trim 1-4px U-turn hooks at open endpoints and apply multi-scale corner-safe smoothing."""
    if len(pts) < 5:
        return pts
    work = list(pts)
    for _trim in range(2):
        if not closed and len(work) >= 6:
            if _vertex_angle_deg(work[0], work[1], work[min(3, len(work) - 1)]) < 58.0:
                work = work[1:]
        if not closed and len(work) >= 6:
            if _vertex_angle_deg(work[-1], work[-2], work[-min(4, len(work))]) < 58.0:
                work = work[:-1]

    n = len(work)
    if n < 5:
        return work
    step_span = 3 if n >= 12 else (2 if n >= 7 else 1)

    def _pass_step(src: list[tuple[float, float]], stride: int) -> list[tuple[float, float]]:
        nxt = list(src)
        for i in range(n):
            if not closed and (i < stride or i > n - 1 - stride):
                continue
            p_wprev = src[(i - step_span) % n] if closed else src[max(0, i - step_span)]
            p_wnext = src[(i + step_span) % n] if closed else src[min(n - 1, i + step_span)]
            if _vertex_angle_deg(p_wprev, src[i], p_wnext) < 122.0:
                continue
            if stride > 1:
                p_m1 = src[(i - 1) % n] if closed else src[max(0, i - 1)]
                p_p1 = src[(i + 1) % n] if closed else src[min(n - 1, i + 1)]
                if (
                    _vertex_angle_deg(src[(i - 2) % n], p_m1, src[i]) < 122.0
                    or _vertex_angle_deg(src[i], p_p1, src[(i + 2) % n]) < 122.0
                ):
                    continue
            p_prev = src[(i - stride) % n]
            p_curr = src[i]
            p_next = src[(i + stride) % n]
            nxt[i] = (
                0.24 * p_prev[0] + 0.52 * p_curr[0] + 0.24 * p_next[0],
                0.24 * p_prev[1] + 0.52 * p_curr[1] + 0.24 * p_next[1],
            )
        return nxt

    if passes >= 8 and n >= 24:
        for _ in range(2):
            work = _pass_step(work, 3)
    if passes >= 6 and n >= 20:
        for _ in range(passes // 2):
            work = _pass_step(work, 2)
    for _ in range(passes):
        work = _pass_step(work, 1)
    return work


def _map_approx_to_source_indices(pts: list[tuple[float, float]], approx: list[list[float]]) -> list[int]:
    """Find monotone closest source index in `pts` for each simplified vertex in `approx`."""
    indices = []
    search_from = 0
    m = len(pts)
    for vx, vy in approx:
        best_i = min(search_from, m - 1)
        best_d = 1e18
        limit = min(m, search_from + max(12, m // 2))
        for k in range(search_from, limit):
            d = (pts[k][0] - vx) ** 2 + (pts[k][1] - vy) ** 2
            if d < best_d:
                best_d = d
                best_i = k
                if d < 0.25:
                    break
        if best_d > 9.0:
            for k in range(m):
                d = (pts[k][0] - vx) ** 2 + (pts[k][1] - vy) ** 2
                if d < best_d:
                    best_d = d
                    best_i = k
        indices.append(best_i)
        search_from = best_i
    return indices


def _snap_polyline_endpoints_to_nodes(
    pts: list[tuple[float, float]],
    fitted_nodes: list[tuple[float, float, float, float]],
    orig_mask: np.ndarray | None = None,
    fitted_circles: list[tuple[float, float, float]] | None = None,
) -> list[tuple[float, float]]:
    """Extend open stem/neck endpoints straight along their own direction onto matched circular node or ring perimeters."""
    if len(pts) < 2 or (not fitted_nodes and not fitted_circles):
        return pts
    work = list(pts)
    mh, mw = orig_mask.shape[:2] if orig_mask is not None else (0, 0)
    combined_targets = list(fitted_nodes)
    if fitted_circles:
        for rcx, rcy, rr in fitted_circles:
            combined_targets.append((rcx, rcy, rr, 0.0))

    for end_idx, adj_idx in ((0, min(5, len(work) - 1)), (-1, max(-len(work), -6))):
        ex, ey = work[end_idx]
        ax, ay = work[adj_idx]
        sdx, sdy = ex - ax, ey - ay
        sln = math.hypot(sdx, sdy)
        if sln < 1e-4:
            continue
        ux_stem, uy_stem = sdx / sln, sdy / sln
        best_target = None
        best_dist = 1e18
        for ncx, ncy, nr, nw in combined_targets:
            dist_c = math.hypot(ex - ncx, ey - ncy)
            is_ring = nw <= 0.0
            if is_ring:
                # Snap T-junctions & angled collars (up to 16px at HD/Ultra-HD stroke widths) onto the ring perimeter
                if abs(dist_c - nr) > 16.0 or abs(math.hypot(ax - ncx, ay - ncy) - nr) < 1.5:
                    continue
                max_step = 18.0
            else:
                if not (nr * 0.40 <= dist_c <= nr + max(20.0, nw * 2.5)) or dist_c < 1e-3:
                    continue
                max_step = max(22.0, nw * 2.8)
            rx, ry = (ex - ncx) / dist_c, (ey - ncy) / dist_c
            # Direction alignment: stems move toward node center; ring junctions can approach at shallow collar angles
            proj = ux_stem * (-rx) + uy_stem * (-ry)
            if not is_ring and proj < 0.38:
                continue
            if is_ring and abs(proj) < 0.15:
                continue
            fx, fy = ex - ncx, ey - ncy
            b = 2.0 * (fx * ux_stem + fy * uy_stem)
            c = fx * fx + fy * fy - nr * nr
            disc = b * b - 4.0 * c
            if disc >= 0.0:
                sqrt_d = math.sqrt(disc)
                t1 = (-b - sqrt_d) * 0.5
                t2 = (-b + sqrt_d) * 0.5
                candidates = [t for t in (t1, t2) if -min(nr * 0.55, 8.0) <= t <= max_step]
                if candidates:
                    t_hit = min(candidates, key=lambda v: abs(v))
                    cand_pt = (ex + ux_stem * t_hit, ey + uy_stem * t_hit)
                else:
                    cand_pt = (ncx + rx * nr, ncy + ry * nr)
            else:
                cand_pt = (ncx + rx * nr, ncy + ry * nr)
            # Guard: verify 5x5 neighborhood around bridge midpoint had foreground ink in orig_mask
            bridge_len = math.hypot(cand_pt[0] - ex, cand_pt[1] - ey)
            if bridge_len > max_step + 1.0:
                continue
            if orig_mask is not None and bridge_len > 2.5:
                mx_i = int(round(0.5 * (ex + cand_pt[0])))
                my_i = int(round(0.5 * (ey + cand_pt[1])))
                y_lo, y_hi = max(0, my_i - 2), min(mh, my_i + 3)
                x_lo, x_hi = max(0, mx_i - 2), min(mw, mx_i + 3)
                if y_lo >= y_hi or x_lo >= x_hi or not np.any(orig_mask[y_lo:y_hi, x_lo:x_hi] > 0):
                    continue
            d_gap = abs(dist_c - nr)
            if d_gap < best_dist:
                best_dist = d_gap
                best_target = cand_pt
        if best_target is not None:
            work[end_idx] = best_target
    return work


def _snap_endpoints_to_emitted_paths(
    pts: list[tuple[float, float]],
    emitted_pts: list[np.ndarray],
    orig_mask: np.ndarray | None = None,
    max_gap: float = 16.0,
) -> list[tuple[float, float]]:
    """Extend open T/Y-junction stems straight along their true incoming direction onto nearby emitted paths."""
    if len(pts) < 4 or not emitted_pts:
        return pts
    work = list(pts)
    mh, mw = orig_mask.shape[:2] if orig_mask is not None else (0, 0)
    for end_idx in (0, -1):
        n_w = len(work)
        if n_w < 4:
            break
        ex, ey = work[end_idx]
        adj_idx = min(4, n_w - 1) if end_idx == 0 else max(-n_w, -5)
        ax, ay = work[adj_idx]

        # Find nearest emitted curve to this endpoint
        best_curve = None
        best_i = 0
        best_d = max_gap
        for curve in emitted_pts:
            if len(curve) < 2:
                continue
            dists = np.hypot(curve[:, 0] - ex, curve[:, 1] - ey)
            min_i = int(np.argmin(dists))
            d = float(dists[min_i])
            if d > best_d:
                continue
            adj_d = float(np.min(np.hypot(curve[:, 0] - ax, curve[:, 1] - ay)))
            if adj_d <= d + 0.5:
                continue
            best_d = d
            best_i = min_i
            best_curve = curve

        if best_curve is None:
            continue

        # Compute clean incoming stem direction outside the Y-junction flare (points 4..12 away from endpoint)
        near_off = min(4, n_w - 2)
        far_off = min(12, n_w - 1)
        p_near = work[near_off] if end_idx == 0 else work[-1 - near_off]
        p_far = work[far_off] if end_idx == 0 else work[-1 - far_off]
        sdx, sdy = p_near[0] - p_far[0], p_near[1] - p_far[1]
        sln = math.hypot(sdx, sdy)
        tx, ty = float(best_curve[best_i, 0]), float(best_curve[best_i, 1])

        hit_pt = None
        if sln > 1.5:
            ux, uy = sdx / sln, sdy / sln
            # Ray-intersect p_near + t*(ux, uy) against local segments of best_curve around best_i
            i_lo = max(0, best_i - 8)
            i_hi = min(len(best_curve) - 1, best_i + 8)
            best_t_err = 1e18
            for k in range(i_lo, i_hi):
                x1, y1 = float(best_curve[k, 0]), float(best_curve[k, 1])
                x2, y2 = float(best_curve[k + 1, 0]), float(best_curve[k + 1, 1])
                sx, sy = x2 - x1, y2 - y1
                denom = ux * sy - uy * sx
                if abs(denom) < 1e-5:
                    continue
                qpx, qpy = x1 - p_near[0], y1 - p_near[1]
                t_ray = (qpx * sy - qpy * sx) / denom
                u_seg = (qpx * uy - qpy * ux) / denom
                if -0.25 <= u_seg <= 1.25 and 0.0 <= t_ray <= max_gap + 18.0:
                    cand_x = p_near[0] + ux * t_ray
                    cand_y = p_near[1] + uy * t_ray
                    err = math.hypot(cand_x - tx, cand_y - ty)
                    if err < 14.0 and err < best_t_err:
                        best_t_err = err
                        hit_pt = (cand_x, cand_y)

        if hit_pt is None:
            hit_pt = (tx, ty)

        # Verify foreground ink bridges p_near -> hit_pt in orig_mask
        bridge_d = math.hypot(hit_pt[0] - ex, hit_pt[1] - ey)
        if bridge_d > max_gap + 2.0:
            continue
        if orig_mask is not None and bridge_d > 2.0:
            mx_i = int(round(0.5 * (ex + hit_pt[0])))
            my_i = int(round(0.5 * (ey + hit_pt[1])))
            y_lo, y_hi = max(0, my_i - 2), min(mh, my_i + 3)
            x_lo, x_hi = max(0, mx_i - 2), min(mw, mx_i + 3)
            if y_lo >= y_hi or x_lo >= x_hi or not np.any(orig_mask[y_lo:y_hi, x_lo:x_hi] > 0):
                continue

        # Replace Y-bent tail points between p_near and end_idx with a single straight segment to hit_pt
        if end_idx == 0:
            work = [hit_pt] + work[near_off:]
        else:
            work = work[:len(work) - near_off] + [hit_pt]
    return work


def simplify_and_fit_bezier(
    pts: list[tuple[float, float]],
    closed: bool,
    eps: float,
    corner_style: str,
    snap_nodes: list[tuple[float, float, float, float]] | None = None,
    orig_mask: np.ndarray | None = None,
    fitted_circles: list[tuple[float, float, float]] | None = None,
) -> str:
    """Snap clean geometric shapes (circle, circular arc, round rect, rect, star) or fit corner-safe cubic Bezier curves."""
    if closed and len(pts) >= 8:
        circle_d = try_fit_circle_or_ellipse(pts)
        if circle_d:
            if fitted_circles is not None:
                arr_c = np.array(pts, dtype=np.float32)
                (ccx, ccy), _ = cv2.minEnclosingCircle(arr_c)
                rr = float(np.mean(np.hypot(arr_c[:, 0] - ccx, arr_c[:, 1] - ccy)))
                if rr >= 24.0:
                    fitted_circles.append((float(ccx), float(ccy), rr))
            return circle_d
        rect_d = try_fit_rectangle_or_roundrect(pts)
        if rect_d:
            return rect_d
        star_d = try_fit_4point_sparkle_star(pts) or try_fit_star_or_polygon(pts)
        if star_d:
            return star_d

    if not closed and corner_style != "sharp" and len(pts) >= 6:
        # Try circular arc BEFORE heavy smoothing on short arcs so small semi-circular chart nodes don't flatten/shrink
        arc_raw = _try_fit_open_circular_arc(pts)
        if arc_raw:
            d_arc, (acx, acy, ar) = arc_raw
            if fitted_circles is not None and ar >= 24.0:
                fitted_circles.append((acx, acy, ar))
            return d_arc

    if corner_style != "sharp":
        # Multi-scale corner-safe smoothing irons out staircase waves along large curves/rings
        smooth_passes = 12 if corner_style == "smooth" else 7
        pts = _smooth_polyline_points(pts, closed=closed, passes=smooth_passes)

    if not closed and (snap_nodes or fitted_circles):
        pts = _snap_polyline_endpoints_to_nodes(pts, snap_nodes or [], orig_mask=orig_mask, fitted_circles=fitted_circles)

    if not closed and corner_style != "sharp" and len(pts) >= 7:
        arc_res = _try_fit_open_circular_arc(pts)
        if arc_res:
            d_arc, (acx, acy, ar) = arc_res
            if fitted_circles is not None and ar >= 24.0:
                fitted_circles.append((acx, acy, ar))
            return d_arc

    if not closed and corner_style != "sharp" and fitted_circles and len(pts) >= 4:
        snap_arc_d = _try_snap_arc_to_fitted_circle(pts, fitted_circles)
        if snap_arc_d:
            return snap_arc_d

    arr = np.array(pts, dtype=np.float32).reshape(-1, 1, 2)
    arc = cv2.arcLength(arr, closed)
    # Keep fine eps on small/medium curves so hand-drawn contours stay glassy smooth instead of polygonal,
    # while still collapsing truly straight lines via the collinear pass below.
    if arc < 65.0:
        local_eps = min(0.45, max(0.28, arc * 0.010))
    elif corner_style == "smooth":
        local_eps = min(max(0.55, eps * 0.38), max(0.45, arc * 0.008))
    else:
        local_eps = min(max(0.65, eps * 0.45), max(0.50, arc * 0.009))
    approx = cv2.approxPolyDP(arr, local_eps, closed).reshape(-1, 2).tolist()
    if len(approx) < 2:
        return ""

    if closed and len(approx) >= 3:
        if math.hypot(approx[0][0] - approx[-1][0], approx[0][1] - approx[-1][1]) < 1.5:
            approx.pop()

    # Collapse redundant near-collinear interior vertices along straight bar/handle/chart edges
    if len(approx) >= 3:
        changed = True
        while changed and len(approx) > (3 if closed else 2):
            changed = False
            n_cur = len(approx)
            start_k = 0 if closed else 1
            end_k = n_cur if closed else n_cur - 1
            for k in range(start_k, end_k):
                pa = approx[(k - 1) % n_cur]
                pb = approx[k]
                pc = approx[(k + 1) % n_cur]
                if _vertex_angle_deg(pa, pb, pc) >= 172.0:
                    dx, dy = pc[0] - pa[0], pc[1] - pa[1]
                    ln = math.hypot(dx, dy)
                    if ln > 1e-5:
                        perp = abs(dx * (pa[1] - pb[1]) - (pa[0] - pb[0]) * dy) / ln
                        if perp <= 0.85:
                            approx.pop(k)
                            changed = True
                            break

    n = len(approx)
    if n < 2:
        return ""
    if n == 2 and not closed:
        return f"M {approx[0][0]:.2f} {approx[0][1]:.2f} L {approx[1][0]:.2f} {approx[1][1]:.2f}"

    if corner_style == "sharp":
        parts = [f"M {approx[0][0]:.2f} {approx[0][1]:.2f}"]
        for p in approx[1:]:
            parts.append(f"L {p[0]:.2f} {p[1]:.2f}")
        if closed:
            parts.append("Z")
        return " ".join(parts)

    src_idxs = _map_approx_to_source_indices(pts, approx)
    base_tension = {"balanced": 0.29, "smooth": 0.34}.get(corner_style, 0.29)
    # Keep true corners & star tips crisp even in smooth mode
    corner_cutoff_deg = 128.0 if corner_style == "balanced" else 120.0

    def get_pt(idx):
        if closed:
            return approx[idx % n]
        return approx[max(0, min(n - 1, idx))]

    def unit_tangent_at(idx):
        if not closed and (idx == 0 or idx == n - 1):
            return None
        p_prev = get_pt(idx - 1)
        p_curr = get_pt(idx)
        p_next = get_pt(idx + 1)
        if _vertex_angle_deg(p_prev, p_curr, p_next) < corner_cutoff_deg:
            return None
        d1x, d1y = p_curr[0] - p_prev[0], p_curr[1] - p_prev[1]
        d2x, d2y = p_next[0] - p_curr[0], p_next[1] - p_curr[1]
        l1, l2 = math.hypot(d1x, d1y), math.hypot(d2x, d2y)
        if l1 < 1e-5 or l2 < 1e-5:
            return None
        tx, ty = (d1x / l1) + (d2x / l2), (d1y / l1) + (d2y / l2)
        tn = math.hypot(tx, ty)
        if tn < 1e-5:
            return None
        return (tx / tn, ty / tn, min(l1, l2))

    def segment_is_straight(idx1, idx2, p1, p2, seg_len):
        if seg_len < 7.5:
            return False
        s1 = src_idxs[idx1 % n]
        s2 = src_idxs[idx2 % n]
        if closed and s2 < s1:
            span = pts[s1:] + pts[:s2 + 1]
        elif s2 >= s1:
            span = pts[s1:s2 + 1]
        else:
            return False
        if len(span) < 3:
            if seg_len >= 22.0:
                return True
            if seg_len >= 8.0:
                a1 = _vertex_angle_deg(get_pt(idx1 - 1), p1, p2) if (closed or idx1 > 0) else 90.0
                a2 = _vertex_angle_deg(p1, p2, get_pt(idx2 + 1)) if (closed or idx2 < n - 1) else 90.0
                return min(a1, a2) < 138.0
            return False
        if seg_len < 15.0:
            # Keep short collar/neck/shoulder edges straight only near crisp corners, never flattening smooth curve caps
            a1 = _vertex_angle_deg(get_pt(idx1 - 1), p1, p2) if (closed or idx1 > 0) else 90.0
            a2 = _vertex_angle_deg(p1, p2, get_pt(idx2 + 1)) if (closed or idx2 < n - 1) else 90.0
            if min(a1, a2) >= 138.0:
                return False
            max_dev = 0.55
        else:
            # Never flatten an interior chord of a smooth same-sign circular/organic curve (e.g. inner ring chords)
            if (closed or idx1 > 0) and (closed or idx2 < n - 1):
                p0 = get_pt(idx1 - 1)
                p3 = get_pt(idx2 + 1)
                a1 = _vertex_angle_deg(p0, p1, p2)
                a2 = _vertex_angle_deg(p1, p2, p3)
                c1 = (p1[0] - p0[0]) * (p2[1] - p1[1]) - (p1[1] - p0[1]) * (p2[0] - p1[0])
                c2 = (p2[0] - p1[0]) * (p3[1] - p2[1]) - (p2[1] - p1[1]) * (p3[0] - p2[0])
                if (142.0 <= a1 < 175.0) and (142.0 <= a2 < 175.0) and (c1 * c2 > 0.0):
                    return False
            max_dev = max(0.42, min(0.75, seg_len * 0.008))
        ux, uy = (p2[0] - p1[0]) / seg_len, (p2[1] - p1[1]) / seg_len
        for px, py in span[1:-1]:
            perp = abs((px - p1[0]) * uy - (py - p1[1]) * ux)
            if perp > max_dev:
                return False
        return True

    parts = [f"M {approx[0][0]:.2f} {approx[0][1]:.2f}"]
    seg_count = n if closed else n - 1

    for i in range(seg_count):
        p1 = get_pt(i)
        p2 = get_pt(i + 1)
        seg_len = math.hypot(p2[0] - p1[0], p2[1] - p1[1])
        if seg_len < 0.5:
            continue

        if segment_is_straight(i, i + 1, p1, p2, seg_len):
            parts.append(f"L {p2[0]:.2f} {p2[1]:.2f}")
            continue

        u1 = unit_tangent_at(i)
        u2 = unit_tangent_at(i + 1)

        if u1 is None and u2 is None:
            parts.append(f"L {p2[0]:.2f} {p2[1]:.2f}")
        else:
            base_h = seg_len * base_tension
            h1 = min(base_h, max(3.0, u1[2] * 0.72)) if u1 is not None else 0.0
            h2 = min(base_h, max(3.0, u2[2] * 0.72)) if u2 is not None else 0.0
            c1x, c1y = (p1[0] + u1[0] * h1, p1[1] + u1[1] * h1) if u1 is not None else (p1[0], p1[1])
            c2x, c2y = (p2[0] - u2[0] * h2, p2[1] - u2[1] * h2) if u2 is not None else (p2[0], p2[1])
            parts.append(f"C {c1x:.2f} {c1y:.2f} {c2x:.2f} {c2y:.2f} {p2[0]:.2f} {p2[1]:.2f}")

    if closed:
        parts.append("Z")
    return " ".join(parts)


def prune_skeleton_spurs(skel: np.ndarray, max_spur_len: int = 10) -> np.ndarray:
    """Iteratively remove short whisker spurs attached to junctions so shapes & brush strokes have zero unnecessary stubs."""
    out = skel.copy()
    offsets = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]

    for _pass in range(2):
        ys, xs = np.where(out > 0)
        if len(ys) == 0:
            break
        active = set(zip(ys.tolist(), xs.tolist()))

        def nbs(pt):
            r, c = pt
            return [(r + dr, c + dc) for dr, dc in offsets if (r + dr, c + dc) in active]

        endpoints = [pt for pt in active if len(nbs(pt)) == 1]
        to_remove = []
        for ep in endpoints:
            branch = [ep]
            curr = ep
            prev = None
            for _ in range(max_spur_len):
                next_pts = [n for n in nbs(curr) if n != prev]
                if not next_pts:
                    break
                if len(next_pts) > 1:
                    to_remove.extend(branch)
                    break
                nxt = next_pts[0]
                if len(nbs(nxt)) > 2:
                    to_remove.extend(branch)
                    break
                branch.append(nxt)
                prev, curr = curr, nxt

        if not to_remove:
            break
        for r, c in to_remove:
            out[r, c] = 0
    return out


def _fit_closed_ring_midline(outer_pts: list[tuple[float, float]], inner_pts: list[tuple[float, float]], eps: float, corner_style: str) -> str | None:
    """Compute exact single-stroke midline ONLY for true geometric closed rings (Circle, Oval, Rect, RoundRect, Star).
    Non-geometric outlined shapes/letters (e.g. E, N, R, B, leaves) return None so they route to Zhang-Suen centerline!"""
    outer_arr = np.array(outer_pts, dtype=np.float32).reshape(-1, 1, 2)
    dists = [abs(cv2.pointPolygonTest(outer_arr, (float(p[0]), float(p[1])), True)) for p in inner_pts[::max(1, len(inner_pts) // 24)]]
    half_t = float(np.median(dists)) * 0.5 if dists else 2.0

    m = cv2.moments(outer_arr)
    if abs(m["m00"]) < 1e-5:
        return None
    cx, cy = m["m10"] / m["m00"], m["m01"] / m["m00"]
    mid_pts = []
    for x, y in outer_pts:
        dx, dy = x - cx, y - cy
        d = math.hypot(dx, dy)
        if d > half_t + 1.0:
            scale = (d - half_t) / d
            mid_pts.append((cx + dx * scale, cy + dy * scale))
        else:
            mid_pts.append((x, y))

    ring_geo = (
        try_fit_circle_or_ellipse(mid_pts)
        or try_fit_rectangle_or_roundrect(mid_pts)
        or try_fit_4point_sparkle_star(mid_pts)
        or try_fit_star_or_polygon(mid_pts)
    )
    if ring_geo:
        return ring_geo

    # Outlined 4-point sparkle stars have rounded outer stroke caps at tips; shrinking outer sparkle params by half_t
    # recovers the exact razor-sharp midline 4-point sparkle star even when the inner hole is small.
    outer_sparkle = _fit_4point_sparkle_params(outer_pts)
    if outer_sparkle:
        scx, scy, sth, sRx, sRy, sc_frac = outer_sparkle
        Rx_mid = max(3.0, sRx - half_t)
        Ry_mid = max(3.0, sRy - half_t)
        return _emit_4point_sparkle_svg(scx, scy, sth, Rx_mid, Ry_mid, max(0.0, sc_frac * 0.88))

    # For outlined stars/polygons (e.g. hollow 5-point star), uniform radial shrinking differs at acute tips vs valleys,
    # and outer tips on thick raster strokes have slight miter/round caps; offsetting inner polygon edges outward by half_t
    # and intersecting adjacent lines recovers the exact razor-sharp centerline polygon!
    inner_poly_d = try_fit_star_or_polygon(inner_pts)
    if inner_poly_d:
        i_pts = _sample_path_vertices(inner_poly_d)
        if len(i_pts) >= 3:
            inner_arr = np.array(i_pts, dtype=np.float32).reshape(-1, 1, 2)
            m_in = len(i_pts)
            offset_lines = []
            for idx in range(m_in):
                p1 = i_pts[idx]
                p2 = i_pts[(idx + 1) % m_in]
                dx, dy = p2[0] - p1[0], p2[1] - p1[1]
                ln = math.hypot(dx, dy)
                if ln < 1e-5:
                    offset_lines = []
                    break
                nx, ny = -dy / ln, dx / ln
                mx, my = 0.5 * (p1[0] + p2[0]), 0.5 * (p1[1] + p2[1])
                if cv2.pointPolygonTest(inner_arr, (float(mx + nx * 2.0), float(my + ny * 2.0)), True) > 0:
                    nx, ny = -nx, -ny
                offset_lines.append(((p1[0] + nx * half_t, p1[1] + ny * half_t), (dx, dy)))

            if len(offset_lines) == m_in:
                mid_poly = []
                valid_poly = True
                for idx in range(m_in):
                    (x1, y1), (d1x, d1y) = offset_lines[(idx - 1) % m_in]
                    (x2, y2), (d2x, d2y) = offset_lines[idx]
                    det = d1x * d2y - d1y * d2x
                    if abs(det) < 1e-4:
                        valid_poly = False
                        break
                    t = ((x2 - x1) * d2y - (y2 - y1) * d2x) / det
                    mid_poly.append((x1 + t * d1x, y1 + t * d1y))
                if valid_poly and len(mid_poly) == m_in:
                    parts = [f"M {mid_poly[0][0]:.2f} {mid_poly[0][1]:.2f}"]
                    for px, py in mid_poly[1:]:
                        parts.append(f"L {px:.2f} {py:.2f}")
                    parts.append("Z")
                    return " ".join(parts)

    return None


def _sample_path_vertices(poly_d: str) -> list[tuple[float, float]]:
    """Extract M/L vertex coordinates from a closed polygon path string."""
    nums = [float(v) for v in __import__('re').findall(r'[-+]?(?:\d*\.\d+|\d+)', poly_d)]
    return [(nums[i], nums[i + 1]) for i in range(0, len(nums) - 1, 2)]


def _path_arc_length(d: str) -> float:
    """Quick approximate length of an SVG path string to reject tiny 2px staircase artifacts."""
    nums = [float(v) for v in __import__('re').findall(r'[-+]?(?:\d*\.\d+|\d+)', d)]
    if len(nums) < 4:
        return 0.0
    total = 0.0
    for i in range(2, len(nums) - 1, 2):
        total += math.hypot(nums[i] - nums[i - 2], nums[i + 1] - nums[i - 1])
    return total


def _sample_path_points(d: str) -> list[tuple[float, float]]:
    """Densely sample points along an SVG path (M, L, C, Z) so redundant-sliver checks match curve interiors too."""
    tokens = __import__('re').findall(r'[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)', d)
    pts = []
    i = 0
    cmd = ''
    cx, cy, sx, sy = 0.0, 0.0, 0.0, 0.0
    while i < len(tokens):
        if tokens[i].isalpha():
            cmd = tokens[i].upper()
            i += 1
            if cmd == 'Z':
                z_steps = max(4, min(80, int(math.hypot(sx - cx, sy - cy) / 2.5)))
                for s in range(1, z_steps + 1):
                    t = s / float(z_steps)
                    pts.append((cx + (sx - cx) * t, cy + (sy - cy) * t))
                cx, cy = sx, sy
            continue
        if cmd == 'M':
            cx, cy = float(tokens[i]), float(tokens[i + 1])
            sx, sy = cx, cy
            pts.append((cx, cy))
            i += 2
            cmd = 'L'
        elif cmd == 'L':
            nx, ny = float(tokens[i]), float(tokens[i + 1])
            l_steps = max(4, min(80, int(math.hypot(nx - cx, ny - cy) / 2.5)))
            for s in range(1, l_steps + 1):
                t = s / float(l_steps)
                pts.append((cx + (nx - cx) * t, cy + (ny - cy) * t))
            cx, cy = nx, ny
            i += 2
        elif cmd == 'C':
            x1, y1, x2, y2, nx, ny = [float(tokens[i + k]) for k in range(6)]
            est_c_len = math.hypot(x1 - cx, y1 - cy) + math.hypot(x2 - x1, y2 - y1) + math.hypot(nx - x2, ny - y2)
            c_steps = max(8, min(140, int(est_c_len / 2.5)))
            for s in range(1, c_steps + 1):
                t = s / float(c_steps)
                mt = 1.0 - t
                px = mt**3 * cx + 3 * mt**2 * t * x1 + 3 * mt * t**2 * x2 + t**3 * nx
                py = mt**3 * cy + 3 * mt**2 * t * y1 + 3 * mt * t**2 * y2 + t**3 * ny
                pts.append((px, py))
            cx, cy = nx, ny
            i += 6
        else:
            i += 1
    return pts


def _is_redundant_fragment(cand_pts: list[tuple[float, float]], existing_point_sets: list[np.ndarray], tol: float = 8.0) -> bool:
    """Reject stray/duplicate edge slivers that sit directly on top of an already-emitted main stroke."""
    if not cand_pts or not existing_point_sets:
        return False
    n = len(cand_pts)
    idxs = sorted({0, n // 4, n // 2, (3 * n) // 4, n - 1})
    check_pts = [cand_pts[k] for k in idxs]
    for ref in existing_point_sets:
        hits = 0
        for px, py in check_pts:
            dists = np.sqrt((ref[:, 0] - px) ** 2 + (ref[:, 1] - py) ** 2)
            if float(np.min(dists)) <= tol:
                hits += 1
        if hits == len(check_pts):
            return True
    return False


def _subpixel_refine_polylines(
    polylines: list[tuple[list[tuple[float, float]], bool]],
    dist_map: np.ndarray,
) -> list[tuple[list[tuple[float, float]], bool]]:
    """Shift integer skeleton points onto the subpixel distance-transform medial ridge to eliminate 1px pixel staircases."""
    mh, mw = dist_map.shape[:2]
    refined = []
    for pts, closed in polylines:
        if len(pts) < 3:
            refined.append((pts, closed))
            continue
        out_pts = []
        n_pts = len(pts)
        for idx, (px, py) in enumerate(pts):
            if not closed and (idx == 0 or idx == n_pts - 1):
                out_pts.append((px, py))
                continue
            ix, iy = int(round(px)), int(round(py))
            if 1 <= ix < mw - 1 and 1 <= iy < mh - 1:
                patch = dist_map[iy - 1:iy + 2, ix - 1:ix + 2]
                w_mat = patch * patch
                w_sum = float(np.sum(w_mat))
                if w_sum > 1e-6:
                    dx = float(np.sum(w_mat * np.array([[-1.0, 0.0, 1.0], [-1.0, 0.0, 1.0], [-1.0, 0.0, 1.0]]))) / w_sum
                    dy = float(np.sum(w_mat * np.array([[-1.0, -1.0, -1.0], [0.0, 0.0, 0.0], [1.0, 1.0, 1.0]]))) / w_sum
                    out_pts.append((px + max(-0.45, min(0.45, dx)), py + max(-0.45, min(0.45, dy))))
                    continue
            out_pts.append((px, py))
        refined.append((out_pts, closed))
    return refined


def trace_mask_to_single_strokes(
    mask: np.ndarray,
    smoothing: str = "medium",
    corner_style: str = "balanced",
    detail_level: str = "high",
    solid_mask_out: str | None = None,
) -> tuple[list[str], bool]:
    """Trace connected components: exact unbroken geometric shapes, Potrace-ready solid masks for thick silhouettes, and smooth de-hooked centerlines for strokes."""
    eps_map = {"low": 0.9, "medium": 1.4, "high": 2.0, "ultra": 2.8}
    eps = eps_map.get(smoothing, 1.6)
    min_len = {"low": 8, "medium": 6, "high": 4, "ultra": 3}.get(detail_level, 4)

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(mask, connectivity=8)
    paths = []
    emitted_pts = []
    complex_mask = np.zeros_like(mask)
    solid_mask = np.zeros_like(mask)
    fitted_nodes = []
    fitted_large_circles = []
    has_solid = False

    # Distinguish silhouette-based icon sheets (e.g. trucks, people, crowd torsos with large filled regions)
    # from pure line-art / coloring pages (e.g. 2027, leaves) where solid dash/ray strokes should stay 1-stroke centerlines.
    geo_dim_global = math.sqrt(float(mask.shape[0]) * float(mask.shape[1]))
    sil_r_thresh = max(14.5, geo_dim_global * 0.013)
    sil_area_thresh = max(600, int((geo_dim_global * geo_dim_global) * 0.0012))
    image_has_silhouettes = False
    for lbl in range(1, num_labels):
        lx, ly, lcw, lch, larea = stats[lbl]
        if larea >= sil_area_thresh and min(lcw, lch) >= int(sil_r_thresh * 1.8):
            lroi = ((labels[max(0, ly - 2):min(mask.shape[0], ly + lch + 2), max(0, lx - 2):min(mask.shape[1], lx + lcw + 2)] == lbl).astype(np.uint8)) * 255
            if float(np.max(cv2.distanceTransform(lroi, cv2.DIST_L2, 5))) >= sil_r_thresh:
                image_has_silhouettes = True
                break

    max_dot_dim = max(24, int(round(geo_dim_global * 0.024)))
    max_dot_area = max(450, int(round(max_dot_dim * max_dot_dim * 0.85)))

    for lbl in range(1, num_labels):
        x, y, cw, ch, area = stats[lbl]
        if area < 4:
            continue
        # Preserve small solid stipple dots / punctuation dots as exact circular Bezier dots before thinning
        if area <= max_dot_area and max(cw, ch) <= max_dot_dim:
            pad_d = 2
            xd0, yd0 = max(0, x - pad_d), max(0, y - pad_d)
            xd1, yd1 = min(mask.shape[1], x + cw + pad_d), min(mask.shape[0], y + ch + pad_d)
            roi_d = ((labels[yd0:yd1, xd0:xd1] == lbl).astype(np.uint8)) * 255
            cnts_d, hier_d = cv2.findContours(roi_d, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
            has_hole_d = hier_d is not None and any(hi[3] >= 0 for hi in hier_d[0])
            if cnts_d and not has_hole_d:
                cnt_d = max(cnts_d, key=cv2.contourArea)
                perim_d = max(cv2.arcLength(cnt_d, True), 1.0)
                area_d = max(cv2.contourArea(cnt_d), float(area) * 0.5)
                hull_d = max(cv2.contourArea(cv2.convexHull(cnt_d)), 1.0)
                solidity_d = area_d / hull_d
                circ_d = (4.0 * math.pi * area_d) / (perim_d * perim_d)
                aspect_d = float(max(cw, ch)) / max(1.0, float(min(cw, ch)))
                if circ_d >= 0.58 and solidity_d >= 0.78 and aspect_d <= 1.60:
                    m_d = cv2.moments(cnt_d)
                    if abs(m_d["m00"]) > 1e-5:
                        dcx = float(xd0) + (m_d["m10"] / m_d["m00"])
                        dcy = float(yd0) + (m_d["m01"] / m_d["m00"])
                    else:
                        dcx = float(x) + cw * 0.5
                        dcy = float(y) + ch * 0.5
                    r_dot = max(0.75, min(2.8, 0.25 * math.sqrt(float(area) / math.pi)))
                    kd = r_dot * KAPPA
                    dot_d = (
                        f"M {dcx:.2f} {(dcy - r_dot):.2f} "
                        f"C {(dcx + kd):.2f} {(dcy - r_dot):.2f} {(dcx + r_dot):.2f} {(dcy - kd):.2f} {(dcx + r_dot):.2f} {dcy:.2f} "
                        f"C {(dcx + r_dot):.2f} {(dcy + kd):.2f} {(dcx + kd):.2f} {(dcy + r_dot):.2f} {dcx:.2f} {(dcy + r_dot):.2f} "
                        f"C {(dcx - kd):.2f} {(dcy + r_dot):.2f} {(dcx - r_dot):.2f} {(dcy + kd):.2f} {(dcx - r_dot):.2f} {dcy:.2f} "
                        f"C {(dcx - r_dot):.2f} {(dcy - kd):.2f} {(dcx - kd):.2f} {(dcy - r_dot):.2f} {dcx:.2f} {(dcy - r_dot):.2f} Z"
                    )
                    paths.append(dot_d)
                    emitted_pts.append(np.array(_sample_path_points(dot_d), dtype=np.float32))
                    continue

        if area < max(8, min_len * 2):
            continue
        pad = 2
        x0, y0 = max(0, x - pad), max(0, y - pad)
        x1, y1 = min(mask.shape[1], x + cw + pad), min(mask.shape[0], y + ch + pad)
        roi = ((labels[y0:y1, x0:x1] == lbl).astype(np.uint8)) * 255

        # Fill 1-2px texture specks in medium regions and small <=24px JPEG specks inside massive (>2500px) solid fills,
        # while strictly preserving seed stripes, acorns, door handles, and truck cutouts.
        contours, hierarchy = cv2.findContours(roi, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
        if hierarchy is not None and len(contours) > 2 and area > 500:
            spec_limit = min(24.0, float(area) * 0.0025) if area > 2500 else 7.0
            filled_any = False
            for h_idx, h_info in enumerate(hierarchy[0]):
                if h_info[3] >= 0:
                    h_area = cv2.contourArea(contours[h_idx])
                    if h_area < spec_limit:
                        cv2.drawContours(roi, contours, h_idx, 255, thickness=-1)
                        filled_any = True
            if filled_any:
                contours, hierarchy = cv2.findContours(roi, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)

        geo_dim = math.sqrt(float(mask.shape[0]) * float(mask.shape[1]))
        dist_map = cv2.distanceTransform(roi, cv2.DIST_L2, 5)
        fg_vals = dist_map[roi > 0]
        max_inscribed_r = float(np.max(fg_vals)) if len(fg_vals) > 0 else 0.0
        p50_r = float(np.median(fg_vals)) if len(fg_vals) > 0 else 0.0
        p90_r = float(np.percentile(fg_vals, 90)) if len(fg_vals) > 0 else 0.0
        solid_r_thresh = max(12.5, geo_dim * 0.011)

        hole_count = sum(1 for hi in hierarchy[0] if hi[3] >= 0) if hierarchy is not None else 0
        hole_area_sum = (
            sum(cv2.contourArea(contours[i]) for i, hi in enumerate(hierarchy[0]) if hi[3] >= 0)
            if hierarchy is not None else 0.0
        )
        fg_to_hole_ratio = float(area) / max(hole_area_sum, 1.0)

        if hierarchy is not None and len(contours) == 2:
            h0, h1 = hierarchy[0][0], hierarchy[0][1]
            if h0[2] == 1 and h1[3] == 0:
                outer_pts = [(float(p[0][0] + x0), float(p[0][1] + y0)) for p in contours[0]]
                inner_pts = [(float(p[0][0] + x0), float(p[0][1] + y0)) for p in contours[1]]
                min_solid_wall_r = max(7.2, geo_dim * 0.0065)
                # Only collapse thin uniform outlined geometric rings into one midline; keep 3x bold outlines single-stroke,
                # while genuinely thick solid rings/tires/cabs (fg/hole >= 0.45 or thick p90 wall) use solid_mask.
                if (
                    max_inscribed_r < min_solid_wall_r
                    or (fg_to_hole_ratio < 0.45 and p90_r < max(11.0, geo_dim * 0.0105))
                    or (fg_to_hole_ratio < 2.2 and max_inscribed_r < solid_r_thresh * 1.15)
                ):
                    ring_d = _fit_closed_ring_midline(outer_pts, inner_pts, eps=eps, corner_style=corner_style)
                    if ring_d:
                        paths.append(ring_d)
                        emitted_pts.append(np.array(_sample_path_points(ring_d), dtype=np.float32))
                        continue
                if (
                    (fg_to_hole_ratio >= 2.2 and max_inscribed_r >= min_solid_wall_r)
                    or (max_inscribed_r >= solid_r_thresh and (fg_to_hole_ratio >= 0.45 or p90_r >= max(11.0, geo_dim * 0.0105)))
                ):
                    if solid_mask_out:
                        solid_mask[y0:y1, x0:x1] = cv2.bitwise_or(solid_mask[y0:y1, x0:x1], roi)
                        has_solid = True
                        continue
                    for cnt_pts in (outer_pts, inner_pts):
                        sub_d = simplify_and_fit_bezier(cnt_pts, closed=True, eps=eps, corner_style=corner_style)
                        if sub_d:
                            paths.append(sub_d)
                            emitted_pts.append(np.array(_sample_path_points(sub_d), dtype=np.float32))
                    continue

        # Multi-hole solid silhouettes (e.g. truck cabs with windows, headlights, grille slits, door handles):
        # route intact solid silhouette to Potrace without misrouting 3x-upscaled bold uniform line-art icons.
        if hierarchy is not None and hole_count >= 2:
            if max_inscribed_r >= max(14.5, geo_dim * 0.014) and (
                p90_r >= max(11.2, geo_dim * 0.0102) or fg_to_hole_ratio >= 3.0
            ):
                if solid_mask_out:
                    solid_mask[y0:y1, x0:x1] = cv2.bitwise_or(solid_mask[y0:y1, x0:x1], roi)
                    has_solid = True
                    continue
                emitted_any = False
                for cnt in contours:
                    if cv2.contourArea(cnt) < 16.0:
                        continue
                    c_pts = [(float(p[0][0] + x0), float(p[0][1] + y0)) for p in cnt]
                    sub_d = simplify_and_fit_bezier(c_pts, closed=True, eps=eps, corner_style=corner_style)
                    if sub_d:
                        paths.append(sub_d)
                        emitted_pts.append(np.array(_sample_path_points(sub_d), dtype=np.float32))
                        emitted_any = True
                if emitted_any:
                    continue

        if hierarchy is not None and len(contours) == 1:
            cnt_area = cv2.contourArea(contours[0])
            perim = cv2.arcLength(contours[0], True)
            thickness_est = (2.0 * cnt_area) / max(perim, 1.0)
            circularity = (4.0 * math.pi * cnt_area) / max(perim * perim, 1.0)
            hull_area = max(cv2.contourArea(cv2.convexHull(contours[0])), 1.0)
            solidity = cnt_area / hull_area
            outer_pts = [(float(p[0][0] + x0), float(p[0][1] + y0)) for p in contours[0]]

            geo_thresh = 6.0 if image_has_silhouettes else 11.0
            if thickness_est > geo_thresh and circularity >= 0.30 and cnt_area > 200:
                geo_d = (
                    try_fit_circle_or_ellipse(outer_pts)
                    or try_fit_rectangle_or_roundrect(outer_pts)
                    or try_fit_star_or_polygon(outer_pts)
                )
                if geo_d:
                    paths.append(geo_d)
                    emitted_pts.append(np.array(_sample_path_points(geo_d), dtype=np.float32))
                    continue

            is_large_solid = max_inscribed_r >= max(9.5, geo_dim * 0.0085) and cnt_area >= 260
            # In silhouette/solid compositions (e.g. radial fireworks), both medium and narrow tapered teardrops
            # outline consistently with larger teardrops rather than splitting into half-outlines / half-sticks.
            is_solid_silhouette_ray = image_has_silhouettes and (
                (cnt_area >= 550 and max_inscribed_r >= 7.0)
                or (
                    cnt_area >= 160
                    and max_inscribed_r >= 3.6
                    and solidity >= 0.76
                    and (max_inscribed_r / max(p50_r, 1.0)) >= 2.05
                )
            )
            is_compact_block = (
                image_has_silhouettes
                and solidity >= 0.72
                and circularity >= 0.32
                and max_inscribed_r >= 5.2
                and cnt_area >= 120
                and max(cw, ch) / max(1, min(cw, ch)) <= 1.85
            )
            # Only route detached small crescent/wedge fragments to solid outlines inside silhouette icon sheets
            # (e.g. crowd shoulders), never turning line-art dashes/firework rays into hollow oval balloons.
            is_crescent_or_wedge = (
                image_has_silhouettes
                and cnt_area >= 65
                and max(cw, ch) <= 95
                and max_inscribed_r >= 3.0
                and 0.24 <= circularity < 0.78
                and (solidity >= 0.45 or (max_inscribed_r / max(p50_r, 1.0)) >= 1.75)
                and (max_inscribed_r / max(p50_r, 1.0)) >= 1.60
            )
            if is_large_solid or is_solid_silhouette_ray or is_compact_block or is_crescent_or_wedge:
                if solid_mask_out:
                    solid_mask[y0:y1, x0:x1] = cv2.bitwise_or(solid_mask[y0:y1, x0:x1], roi)
                    has_solid = True
                    continue
                solid_d = simplify_and_fit_bezier(outer_pts, closed=True, eps=eps, corner_style=corner_style)
                if solid_d:
                    paths.append(solid_d)
                    emitted_pts.append(np.array(_sample_path_points(solid_d), dtype=np.float32))
                    continue

        # Extract true small circular eyelets/chart-nodes BEFORE skeletonization so T-junctions never turn circles into teardrops
        if hierarchy is not None and hole_count >= 1:
            roi_h, roi_w = roi.shape[:2]
            for h_idx, h_info in enumerate(hierarchy[0]):
                if h_info[3] < 0:
                    continue
                h_cnt = contours[h_idx]
                h_area = cv2.contourArea(h_cnt)
                if not (85.0 <= h_area <= 1400.0):
                    continue
                h_perim = cv2.arcLength(h_cnt, True)
                if h_perim < 32.0:
                    continue
                h_circ = (4.0 * math.pi * h_area) / (h_perim * h_perim)
                if h_circ < 0.80:
                    continue
                h_arr = h_cnt.reshape(-1, 2).astype(np.float32)
                (h_cx, h_cy), r_hole = cv2.minEnclosingCircle(h_arr)
                if not (5.2 <= r_hole <= 24.0):
                    continue
                r_dists = np.hypot(h_arr[:, 0] - h_cx, h_arr[:, 1] - h_cy)
                r_mean = float(np.mean(r_dists))
                if (
                    float(np.mean(np.abs(r_dists - r_mean))) > max(0.55, r_mean * 0.11)
                    or float(np.max(np.abs(r_dists - r_mean))) > max(1.0, r_mean * 0.20)
                ):
                    continue

                # Measure surrounding ring wall thickness along 24 rays outward from (h_cx, h_cy)
                max_probe = max(36.0, r_mean * 3.8)
                wall_samples = []
                for k_ray in range(24):
                    ang = (2.0 * math.pi * k_ray) / 24.0
                    ca, sa = math.cos(ang), math.sin(ang)
                    r_step = r_mean
                    exited = False
                    while r_step <= r_mean + max_probe:
                        px_i = int(round(h_cx + ca * r_step))
                        py_i = int(round(h_cy + sa * r_step))
                        if px_i < 0 or px_i >= roi_w or py_i < 0 or py_i >= roi_h or roi[py_i, px_i] == 0:
                            if r_step > r_mean + 0.8:
                                wall_samples.append(r_step - r_mean)
                                exited = True
                            break
                        r_step += 0.75
                    if not exited and 0 <= int(round(h_cx + ca * (r_mean + 2.0))) < roi_w:
                        pass
                if len(wall_samples) >= 18:
                    w_med = float(np.median(wall_samples))
                    w_iqr = float(np.percentile(wall_samples, 75) - np.percentile(wall_samples, 25))
                    if 1.8 <= w_med <= 32.0 and w_iqr <= max(2.6, 0.34 * w_med):
                        r_mid = r_mean + 0.5 * w_med
                        gx, gy = float(h_cx + x0), float(h_cy + y0)
                        kk = r_mid * KAPPA
                        circ_d = (
                            f"M {gx:.2f} {(gy - r_mid):.2f} "
                            f"C {(gx + kk):.2f} {(gy - r_mid):.2f} {(gx + r_mid):.2f} {(gy - kk):.2f} {(gx + r_mid):.2f} {gy:.2f} "
                            f"C {(gx + r_mid):.2f} {(gy + kk):.2f} {(gx + kk):.2f} {(gy + r_mid):.2f} {gx:.2f} {(gy + r_mid):.2f} "
                            f"C {(gx - kk):.2f} {(gy + r_mid):.2f} {(gx - r_mid):.2f} {(gy + kk):.2f} {(gx - r_mid):.2f} {gy:.2f} "
                            f"C {(gx - r_mid):.2f} {(gy - kk):.2f} {(gx - kk):.2f} {(gy - r_mid):.2f} {gx:.2f} {(gy - r_mid):.2f} Z"
                        )
                        paths.append(circ_d)
                        emitted_pts.append(np.array(_sample_path_points(circ_d), dtype=np.float32))
                        fitted_nodes.append((gx, gy, r_mid, w_med))
                        cv2.circle(roi, (int(round(h_cx)), int(round(h_cy))), int(round(r_mean + w_med + 0.5)), 0, thickness=-1)

        # Route paint brush strokes, sound waves, pencil lines, and complex multi-branch shapes to centerline skeletonizer
        complex_mask[y0:y1, x0:x1] = cv2.bitwise_or(complex_mask[y0:y1, x0:x1], roi)

    if np.any(complex_mask > 0):
        # Gentle 3x3 subpixel smoothing keeps small cursive loops (e.g. hand palm loops) open and unbroken
        complex_smooth = cv2.GaussianBlur(complex_mask, (3, 3), 0.40)
        _, complex_smooth = cv2.threshold(complex_smooth, 127, 255, cv2.THRESH_BINARY)
        dist_ridge = cv2.distanceTransform(complex_smooth, cv2.DIST_L2, 5)
        skel = zhang_suen_thinning(complex_smooth)
        skel = prune_skeleton_spurs(skel, max_spur_len=5)
        raw_polys = extract_skeleton_polylines(skel, min_len=2)
        raw_polys = _subpixel_refine_polylines(raw_polys, dist_ridge)
        merged = merge_connected_polylines(raw_polys, max_gap=2.8)
        merged = [(pts, cl) for (pts, cl) in merged if len(pts) >= min_len]
        merged.sort(key=lambda item: len(item[0]), reverse=True)

        # Post-merge junction-dent straightening: erase medial-ridge Y-flares where open T-stems meet smooth bars/circles
        open_endpoints = []
        for m_pts, m_cl in merged:
            if not m_cl and len(m_pts) >= 2:
                open_endpoints.append(m_pts[0])
                open_endpoints.append(m_pts[-1])
        if open_endpoints:
            ep_arr = np.array(open_endpoints, dtype=np.float32)
            cleaned_merged = []
            for m_pts, m_cl in merged:
                n_m = len(m_pts)
                if n_m >= 16:
                    pts_arr = np.array(m_pts, dtype=np.float32)
                    work_m = list(m_pts)
                    # Find interior indices near another branch's endpoint
                    for k_m in range(n_m):
                        if not m_cl and (k_m < 7 or k_m > n_m - 8):
                            continue
                        px_m, py_m = pts_arr[k_m]
                        # Skip if this point IS one of the polyline's own endpoints
                        d_ep = np.hypot(ep_arr[:, 0] - px_m, ep_arr[:, 1] - py_m)
                        if float(np.min(d_ep)) <= 9.0:
                            # Make sure it's not just matching its own endpoint
                            if not m_cl and (math.hypot(px_m - m_pts[0][0], py_m - m_pts[0][1]) < 1.0 or math.hypot(px_m - m_pts[-1][0], py_m - m_pts[-1][1]) < 1.0):
                                continue
                            p_lo = work_m[(k_m - 7) % n_m]
                            p_mid = work_m[k_m]
                            p_hi = work_m[(k_m + 7) % n_m]
                            v1x, v1y = p_mid[0] - p_lo[0], p_mid[1] - p_lo[1]
                            v2x, v2y = p_hi[0] - p_mid[0], p_hi[1] - p_mid[1]
                            l1, l2 = math.hypot(v1x, v1y), math.hypot(v2x, v2y)
                            if l1 > 1e-4 and l2 > 1e-4 and ((v1x * v2x + v1y * v2y) / (l1 * l2)) >= 0.72:
                                for off in range(-6, 7):
                                    t = (off + 7) / 14.0
                                    work_m[(k_m + off) % n_m] = (
                                        p_lo[0] + t * (p_hi[0] - p_lo[0]),
                                        p_lo[1] + t * (p_hi[1] - p_lo[1]),
                                    )
                    cleaned_merged.append((work_m, m_cl))
                else:
                    cleaned_merged.append((m_pts, m_cl))
            merged = cleaned_merged

        unfolded_merged = []
        for pts, cl in merged:
            # Unfold flat zero-area back-and-forth skeleton hairpins into clean single-stroke open lines
            if cl and len(pts) >= 6:
                arr_hp = np.array(pts, dtype=np.float32)
                hp_area = abs(cv2.contourArea(arr_hp))
                hp_perim = cv2.arcLength(arr_hp, True)
                if (2.0 * hp_area) / max(hp_perim, 1.0) < 1.35:
                    diffs = arr_hp[:, None, :] - arr_hp[None, :, :]
                    dmat = diffs[:, :, 0] ** 2 + diffs[:, :, 1] ** 2
                    i_a, i_b = divmod(int(np.argmax(dmat)), len(pts))
                    if i_a > i_b:
                        i_a, i_b = i_b, i_a
                    seg1 = pts[i_a:i_b + 1]
                    seg2 = list(reversed(pts[i_b:] + pts[:i_a + 1]))
                    use_seg = seg1 if len(seg1) >= 2 else seg2
                    if len(use_seg) >= 2:
                        pts = use_seg
                        cl = False
            unfolded_merged.append((pts, cl))
        merged = unfolded_merged

        if fitted_nodes:
            def _in_node_halo(px: float, py: float) -> bool:
                for ncx, ncy, nr, nw in fitted_nodes:
                    if math.hypot(px - ncx, py - ncy) <= nr + 0.55 * nw + 1.8:
                        return True
                return False

            snapped_merged = []
            for pts, cl in merged:
                if not cl:
                    pts = list(pts)
                    # Strip leading/trailing residual crescent pixels sitting inside an extracted circle node's ring wall
                    while len(pts) > 2 and _in_node_halo(pts[0][0], pts[0][1]):
                        pts.pop(0)
                    while len(pts) > 2 and _in_node_halo(pts[-1][0], pts[-1][1]):
                        pts.pop()
                    if len(pts) < 2 or (len(pts) <= 22 and all(_in_node_halo(px, py) for px, py in pts)):
                        continue
                snapped_merged.append((pts, cl))
            snapped_merged.sort(key=lambda item: len(item[0]), reverse=True)
            merged = snapped_merged

        min_arc = {"low": 10.0, "medium": 7.0, "high": 4.2, "ultra": 3.0}.get(detail_level, 4.5)
        for pts, closed in merged:
            if not closed and emitted_pts and len(pts) >= 5:
                interior_pts = pts[1:-1] if len(pts) >= 7 else pts
                if _is_redundant_fragment(interior_pts, emitted_pts, tol=5.0):
                    continue
            if not closed and emitted_pts:
                pts = _snap_endpoints_to_emitted_paths(pts, emitted_pts, orig_mask=mask, max_gap=20.0)
            d = simplify_and_fit_bezier(
                pts,
                closed,
                eps=eps,
                corner_style=corner_style,
                snap_nodes=fitted_nodes,
                orig_mask=mask,
                fitted_circles=fitted_large_circles,
            )
            if not d:
                continue
            arc_len = _path_arc_length(d)
            if arc_len < min_arc:
                continue
            if (arc_len < 42.0 and _is_redundant_fragment(pts, emitted_pts, tol=4.8)) or (
                not closed and len(pts) >= 5 and _is_redundant_fragment(pts, emitted_pts, tol=3.2)
            ) or (
                closed and arc_len < 36.0 and _is_redundant_fragment(pts, emitted_pts, tol=6.5)
            ):
                continue
            paths.append(d)
            sampled = _sample_path_points(d)
            if len(sampled) >= 2:
                emitted_pts.append(np.array(sampled, dtype=np.float32))

    if has_solid and solid_mask_out:
        # Gentle 3x3 subpixel smoothing before Potrace removes 1px staircase jitter without rounding 90° rect/arrow corners into capsules
        if corner_style != "sharp":
            k_g = 3
            sigma = 0.72 if corner_style == "smooth" else 0.52
            solid_mask = cv2.GaussianBlur(solid_mask, (k_g, k_g), sigma)
            _, solid_mask = cv2.threshold(solid_mask, 127, 255, cv2.THRESH_BINARY)
        cv2.imwrite(solid_mask_out, 255 - solid_mask)

    return paths, has_solid


def trace_contours_to_single_strokes(mask: np.ndarray, smoothing: str = "medium", corner_style: str = "balanced") -> list[str]:
    """Extract clean outer/inner contours of a solid shape as unbroken single closed stroke paths (no fill)."""
    contours, _ = cv2.findContours(mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)
    eps_map = {"low": 1.0, "medium": 1.6, "high": 2.4, "ultra": 3.4}
    eps = eps_map.get(smoothing, 1.6)
    paths = []
    for cnt in contours:
        if cv2.contourArea(cnt) < 24 and len(cnt) < 6:
            continue
        pts = [(float(p[0][0]), float(p[0][1])) for p in cnt]
        d = simplify_and_fit_bezier(pts, closed=True, eps=eps, corner_style=corner_style)
        if d:
            paths.append(d)
    return paths
