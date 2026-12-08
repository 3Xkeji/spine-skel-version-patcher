"""生成插件图标 icon.png（256x256）。需要 Pillow。"""

from PIL import Image, ImageDraw, ImageFont
import os

SIZE = 256
BG = (22, 27, 34, 255)
ACCENT = (56, 189, 248, 255)
WHITE = (240, 246, 252, 255)
MUTED = (110, 122, 138, 255)

img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(img)

# 圆角底板
draw.rounded_rectangle([8, 8, SIZE - 8, SIZE - 8], radius=44, fill=BG, outline=(48, 54, 61, 255), width=3)

# 背景里的一条"骨骼链条"曲线
points = []
for i in range(61):
    t = i / 60.0
    x = 44 + t * 168
    y = 150 - 44 * abs(__import__("math").sin(t * 3.14159))
    points.append((x, y))
draw.line(points, fill=(45, 55, 72, 255), width=10, joint="curve")
for i in range(0, 61, 12):
    x, y = points[i]
    draw.ellipse([x - 7, y - 7, x + 7, y + 7], fill=(60, 72, 94, 255))

# 顶部小标签
font_small = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 26)
draw.text((46, 42), "SPINE", font=font_small, fill=MUTED)

# 主文本 3.8 → 96
font_big = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 58)
font_ver = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 40)

draw.text((44, 78), "3.8", font=font_big, fill=WHITE)
arrow = "→"
draw.text((136, 84), arrow, font=font_big, fill=ACCENT)
draw.text((196, 92), "96", font=font_ver, fill=ACCENT)

# 底部一条强调线
draw.rounded_rectangle([44, 196, 212, 202], radius=3, fill=ACCENT)

out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icon.png")
img.save(out, "PNG")
print("written", out, img.size)
