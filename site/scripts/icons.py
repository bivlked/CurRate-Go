"""Иконки сайта из значка программы (рубль на монете).

Запуск из корня репозитория: python site/scripts/icons.py
Пишет site/public/favicon.ico (16, 32, 48 из build/windows/icon.ico, где мелкие
размеры подогнаны вручную), site/public/apple-touch-icon.png (180x180 на фоне
сайта: iOS заливает прозрачность чёрным) и значки страницы пересчёта как приложения
(манифесты site/public/manifest.webmanifest и site/public/en/manifest.webmanifest):
icon-192.png и icon-512.png - монета на прозрачном фоне, icon-maskable-512.png - на фоне
сайта, монета внутри безопасного круга (80% стороны), который Android не обрезает.
"""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / 'site' / 'public'
BG = (255, 247, 236, 255)  # --bg скина warm

ico = Image.open(ROOT / 'build' / 'windows' / 'icon.ico')
frames = []
for size in (16, 32, 48):
    ico.size = (size, size)
    frames.append(ico.convert('RGBA').copy())
# Pillow берёт размеры не больше базового кадра, поэтому база - самый крупный, остальные - готовые кадры.
frames[-1].save(PUBLIC / 'favicon.ico', format='ICO', sizes=[f.size for f in frames], append_images=frames[:-1])

coin = Image.open(ROOT / 'build' / 'appicon.png').convert('RGBA')
coin = coin.crop(coin.getbbox())
touch = Image.new('RGBA', (180, 180), BG)
touch.alpha_composite(coin.resize((148, 148), Image.LANCZOS), (16, 16))
touch.convert('RGB').save(PUBLIC / 'apple-touch-icon.png', optimize=True)

for size in (192, 512):
    pad = round(size * 0.04)
    icon = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    icon.alpha_composite(coin.resize((size - 2 * pad, size - 2 * pad), Image.LANCZOS), (pad, pad))
    icon.save(PUBLIC / f'icon-{size}.png', optimize=True)

# Монета 64% стороны: её край (радиус 0,32) внутри безопасного круга радиусом 0,4.
masked = Image.new('RGBA', (512, 512), BG)
side = round(512 * 0.64)
masked.alpha_composite(coin.resize((side, side), Image.LANCZOS), ((512 - side) // 2, (512 - side) // 2))
# Без прозрачности палитра из 256 цветов неотличима на глаз и вдвое меньше (у прозрачных краёв она даёт ступеньки).
masked.convert('RGB').quantize(256).save(PUBLIC / 'icon-maskable-512.png', optimize=True)
print('ok')
