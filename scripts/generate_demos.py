"""Generate 5 rich, realistic demo raster PNG images for StockLine AI's 'Try Demo Image' & gallery."""
import os
import math
import cv2
import numpy as np

OUT_DIR = os.path.join(os.path.dirname(__file__), '..', 'public', 'assets', 'demos')
os.makedirs(OUT_DIR, exist_ok=True)


def make_camera():
    img = np.full((720, 900, 3), (242, 244, 248), dtype=np.uint8)
    # Soft studio backdrop gradient
    for y in range(720):
        c = int(245 - (y / 720.0) * 28)
        img[y, :] = (c + 4, c + 2, c)

    # Shadow
    cv2.ellipse(img, (450, 560), (260, 26), 0, 0, 360, (195, 200, 210), -1)
    # Camera body
    cv2.rectangle(img, (190, 220), (710, 540), (48, 52, 62), -1)
    cv2.rectangle(img, (190, 220), (710, 295), (210, 215, 225), -1)
    cv2.rectangle(img, (190, 220), (710, 540), (28, 30, 38), 6)
    # Pentaprism top
    pts = np.array([[320, 220], [375, 145], [525, 145], [580, 220]], np.int32)
    cv2.fillPoly(img, [pts], (200, 206, 218))
    cv2.polylines(img, [pts], True, (30, 34, 42), 5)
    # Shutter & dial
    cv2.rectangle(img, (235, 192), (295, 220), (90, 95, 108), -1)
    cv2.rectangle(img, (600, 185), (670, 220), (130, 136, 148), -1)
    cv2.circle(img, (240, 258), 16, (220, 80, 75), -1)
    # Grip texture
    cv2.rectangle(img, (198, 305), (295, 532), (34, 38, 46), -1)
    for gx in range(210, 290, 12):
        cv2.line(img, (gx, 315), (gx, 522), (55, 60, 70), 2)
    # Lens rings
    cv2.circle(img, (475, 400), 138, (185, 192, 204), -1)
    cv2.circle(img, (475, 400), 138, (25, 28, 35), 6)
    cv2.circle(img, (475, 400), 114, (42, 46, 56), -1)
    cv2.circle(img, (475, 400), 92, (24, 28, 36), -1)
    cv2.circle(img, (475, 400), 68, (65, 95, 145), -1)
    cv2.circle(img, (475, 400), 42, (25, 40, 68), -1)
    cv2.circle(img, (445, 372), 18, (215, 235, 255), -1)
    cv2.circle(img, (505, 425), 8, (160, 195, 235), -1)
    # Viewfinder window
    cv2.rectangle(img, (595, 320), (675, 370), (50, 70, 95), -1)
    cv2.rectangle(img, (595, 320), (675, 370), (22, 24, 30), 4)

    img = cv2.GaussianBlur(img, (3, 3), 0.6)
    cv2.imwrite(os.path.join(OUT_DIR, 'demo-camera.png'), img)


def make_botanical():
    img = np.full((800, 750, 3), (248, 250, 246), dtype=np.uint8)
    # Pot
    pot = np.array([[285, 560], [465, 560], [435, 725], [315, 725]], np.int32)
    cv2.fillPoly(img, [pot], (115, 142, 178))
    cv2.polylines(img, [pot], True, (45, 58, 75), 5)
    cv2.rectangle(img, (270, 535), (480, 565), (132, 162, 198), -1)
    cv2.rectangle(img, (270, 535), (480, 565), (45, 58, 75), 5)

    # Stems
    cv2.line(img, (375, 535), (375, 210), (58, 118, 72), 10)
    cv2.line(img, (375, 535), (225, 325), (65, 130, 80), 8)
    cv2.line(img, (375, 535), (530, 315), (52, 110, 65), 8)

    def draw_leaf(cx, cy, rx, ry, angle, color):
        overlay = img.copy()
        cv2.ellipse(overlay, (cx, cy), (rx, ry), angle, 0, 360, color, -1)
        cv2.ellipse(overlay, (cx, cy), (rx, ry), angle, 0, 360, (28, 68, 38), 5)
        rad = math.radians(angle)
        dx = int(math.cos(rad) * rx * 0.85)
        dy = int(math.sin(rad) * rx * 0.85)
        cv2.line(overlay, (cx - dx, cy - dy), (cx + dx, cy + dy), (32, 76, 44), 4)
        img[:] = overlay

    draw_leaf(375, 215, 115, 68, -90, (78, 162, 92))
    draw_leaf(225, 330, 105, 58, -145, (92, 175, 106))
    draw_leaf(525, 325, 105, 58, -35, (68, 148, 82))
    draw_leaf(270, 440, 80, 44, -155, (82, 168, 96))
    draw_leaf(485, 445, 80, 44, -25, (72, 152, 86))

    img = cv2.GaussianBlur(img, (3, 3), 0.5)
    cv2.imwrite(os.path.join(OUT_DIR, 'demo-botanical.png'), img)


def make_owl():
    img = np.full((760, 760, 3), (246, 247, 252), dtype=np.uint8)
    # Branch
    cv2.line(img, (120, 610), (640, 580), (92, 68, 52), 20)
    # Owl body
    cv2.ellipse(img, (380, 415), (155, 185), 0, 0, 360, (124, 108, 98), -1)
    cv2.ellipse(img, (380, 415), (155, 185), 0, 0, 360, (36, 32, 30), 6)
    # Belly
    cv2.ellipse(img, (380, 465), (96, 118), 0, 0, 360, (226, 218, 206), -1)
    for row_y in range(390, 540, 34):
        for col_x in range(320, 450, 36):
            cv2.ellipse(img, (col_x, row_y), (12, 8), 0, 0, 180, (110, 96, 86), 4)
    # Wings
    cv2.ellipse(img, (240, 435), (48, 128), 14, 0, 360, (86, 74, 66), -1)
    cv2.ellipse(img, (240, 435), (48, 128), 14, 0, 360, (30, 26, 24), 5)
    cv2.ellipse(img, (520, 435), (48, 128), -14, 0, 360, (86, 74, 66), -1)
    cv2.ellipse(img, (520, 435), (48, 128), -14, 0, 360, (30, 26, 24), 5)
    # Ear tufts
    ear_l = np.array([[240, 270], [215, 175], [315, 235]], np.int32)
    ear_r = np.array([[520, 270], [545, 175], [445, 235]], np.int32)
    cv2.fillPoly(img, [ear_l, ear_r], (98, 84, 76))
    cv2.polylines(img, [ear_l, ear_r], True, (30, 26, 24), 5)
    # Eyes
    for ex in (315, 445):
        cv2.circle(img, (ex, 290), 56, (240, 236, 228), -1)
        cv2.circle(img, (ex, 290), 56, (34, 30, 28), 5)
        cv2.circle(img, (ex, 290), 32, (62, 168, 224), -1)
        cv2.circle(img, (ex, 290), 18, (22, 22, 26), -1)
        cv2.circle(img, (ex - 8, 280), 7, (255, 255, 255), -1)
    # Beak
    beak = np.array([[358, 325], [402, 325], [380, 372]], np.int32)
    cv2.fillPoly(img, [beak], (65, 185, 235))
    cv2.polylines(img, [beak], True, (32, 28, 26), 5)

    cv2.imwrite(os.path.join(OUT_DIR, 'demo-owl.png'), img)


def make_portrait():
    img = np.full((800, 720, 3), (245, 242, 238), dtype=np.uint8)
    # Shoulders
    cv2.ellipse(img, (360, 760), (220, 170), 0, 180, 360, (62, 74, 98), -1)
    cv2.ellipse(img, (360, 760), (220, 170), 0, 180, 360, (28, 32, 42), 5)
    # Neck
    cv2.rectangle(img, (315, 470), (405, 620), (195, 212, 232), -1)
    cv2.rectangle(img, (315, 470), (405, 620), (35, 38, 46), 4)
    # Hair back
    cv2.ellipse(img, (360, 280), (155, 185), 0, 0, 360, (42, 36, 38), -1)
    cv2.circle(img, (445, 155), 62, (42, 36, 38), -1)
    # Face
    cv2.ellipse(img, (360, 335), (112, 145), 0, 0, 360, (206, 222, 242), -1)
    cv2.ellipse(img, (360, 335), (112, 145), 0, 0, 360, (30, 30, 34), 4)
    # Hair fringe
    cv2.ellipse(img, (360, 218), (118, 65), -8, 180, 360, (42, 36, 38), -1)
    # Eyes & brows
    for ex in (315, 405):
        cv2.ellipse(img, (ex, 315), (18, 10), 0, 0, 360, (255, 255, 255), -1)
        cv2.circle(img, (ex, 315), 7, (35, 35, 45), -1)
        cv2.ellipse(img, (ex, 315), (18, 10), 0, 0, 360, (30, 30, 34), 3)
        cv2.line(img, (ex - 22, 290), (ex + 22, 287), (36, 32, 34), 5)
    # Nose & lips
    cv2.polylines(img, [np.array([[360, 318], [352, 368], [372, 372]], np.int32)], False, (45, 42, 44), 3)
    cv2.ellipse(img, (360, 412), (28, 10), 0, 0, 180, (82, 82, 165), 4)

    img = cv2.GaussianBlur(img, (3, 3), 0.5)
    cv2.imwrite(os.path.join(OUT_DIR, 'demo-portrait.png'), img)


def make_coffee():
    img = np.full((740, 820, 3), (248, 245, 240), dtype=np.uint8)
    # Saucer
    cv2.ellipse(img, (410, 555), (225, 48), 0, 0, 360, (215, 220, 228), -1)
    cv2.ellipse(img, (410, 555), (225, 48), 0, 0, 360, (36, 38, 46), 6)
    # Handle
    cv2.ellipse(img, (575, 415), (65, 78), 0, -90, 90, (36, 38, 46), 18)
    # Cup body
    cup = np.array([[255, 310], [565, 310], [520, 540], [300, 540]], np.int32)
    cv2.fillPoly(img, [cup], (235, 238, 244))
    cv2.polylines(img, [cup], True, (34, 36, 44), 6)
    # Rim & coffee
    cv2.ellipse(img, (410, 310), (155, 36), 0, 0, 360, (220, 224, 232), -1)
    cv2.ellipse(img, (410, 310), (155, 36), 0, 0, 360, (34, 36, 44), 5)
    cv2.ellipse(img, (410, 314), (132, 24), 0, 0, 360, (58, 76, 108), -1)
    # Steam waves
    for sx in (345, 410, 475):
        pts = np.array([
            [sx, 255], [sx - 18, 210], [sx + 16, 165], [sx - 10, 115]
        ], np.int32)
        cv2.polylines(img, [pts], False, (95, 102, 116), 7)

    cv2.imwrite(os.path.join(OUT_DIR, 'demo-coffee.png'), img)


if __name__ == '__main__':
    make_camera()
    make_botanical()
    make_owl()
    make_portrait()
    make_coffee()
    print('Generated 5 demo images in', OUT_DIR)
