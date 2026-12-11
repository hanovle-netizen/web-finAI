"""Draws synthetic receipts for the eval set. Needs Pillow, so it is run with the system python.

Usage: python3 make_receipts.py OUT_DIR YYYY-MM-DD
"""
import subprocess
import sys
from datetime import date
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

out = Path(sys.argv[1])
day = date.fromisoformat(sys.argv[2]).strftime("%d.%m.%Y")
font_path = subprocess.run(["fc-match", "-f", "%{file}", "DejaVu Sans Mono"], capture_output=True, text=True).stdout
font = ImageFont.truetype(font_path, 22)

RECEIPTS = {
    "grocery": ["ООО ПЯТЁРОЧКА", "КАССОВЫЙ ЧЕК", "", "Молоко 1л          94.50", "Хлеб               58.00",
                "Сыр 200г          215.00", "Яблоки 1кг        120.00", "", "ИТОГ             487.50"],
    "pharmacy": ["АПТЕКА ЗДОРОВЬЕ", "КАССОВЫЙ ЧЕК", "", "Парацетамол       112.00", "Спрей для горла   480.00",
                 "Витамин C         320.00", "", "ИТОГ             912.00"],
    "cafe": ["КАФЕ «УЮТ»", "СЧЁТ", "", "Паста             620.00", "Салат             430.00",
             "Капучино          290.00", "", "ИТОГ            1340.00"],
    "fuel": ["АЗС ГАЗПРОМНЕФТЬ", "КАССОВЫЙ ЧЕК", "", "АИ-95 33.3 л     2100.00", "", "ИТОГ            2100.00"],
}

for name, lines in RECEIPTS.items():
    lines = lines + ["", f"ДАТА {day}  14:32", "СПАСИБО ЗА ПОКУПКУ"]
    image = Image.new("RGB", (480, 60 + 34 * len(lines)), "white")
    draw = ImageDraw.Draw(image)
    for i, line in enumerate(lines):
        draw.text((30, 30 + 34 * i), line, font=font, fill="black")
    image.save(out / f"{name}.png")

# Not a receipt at all: the assistant must not record anything for it.
image = Image.new("RGB", (480, 480), (120, 170, 220))
draw = ImageDraw.Draw(image)
draw.ellipse((300, 60, 400, 160), fill=(250, 210, 60))
draw.polygon([(0, 480), (180, 220), (360, 480)], fill=(70, 120, 70))
draw.polygon([(160, 480), (330, 280), (480, 480)], fill=(90, 140, 80))
image.save(out / "landscape.png")
