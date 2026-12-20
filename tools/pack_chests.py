"""Pack Blender-rendered transparent frames into 6x6 WebP sprite sheets.
Run after render_chests.py (Blender background mode), using Python with Pillow.
"""
from pathlib import Path
from PIL import Image
import os
source=Path(os.environ.get('FUNGRADE_CHEST_OUT','/tmp/fungrade-chest-render'))
dest=Path(__file__).resolve().parents[1]/'public'
for tier,name in enumerate(['silver','teal','gold']):
    atlas=Image.new('RGBA',(1200,1200))
    for f in range(33):
        im=Image.open(source/f't{tier}-{f:02}.png').convert('RGBA')
        assert im.size==(200,200)
        bbox=im.getchannel('A').getbbox()
        assert bbox and all([bbox[0]>1,bbox[1]>1,bbox[2]<199,bbox[3]<199]),(tier,f,bbox)
        atlas.paste(im,(f%6*200,f//6*200))
    atlas.save(dest/f'chest-{name}.webp',quality=88,method=6)
    print(name,(dest/f'chest-{name}.webp').stat().st_size)
