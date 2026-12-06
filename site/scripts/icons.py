"""Иконки сайта из значка программы (рубль на монете).

Запуск из корня репозитория: python site/scripts/icons.py
Пишет site/public/favicon.ico (16, 32, 48 из build/windows/icon.ico, где мелкие
размеры подогнаны вручную) и site/public/apple-touch-icon.png (180x180 на фоне
сайта: iOS заливает прозрачность чёрным).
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
coin = coin.crop(coin.getbbox()).resize((148, 148), Image.LANCZOS)
touch = Image.new('RGBA', (180, 180), BG)
touch.alpha_composite(coin, (16, 16))
touch.convert('RGB').save(PUBLIC / 'apple-touch-icon.png', optimize=True)
print('ok')
