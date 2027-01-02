"""Build the four coarse levels on the data host."""
from pathlib import Path
from io import BytesIO
from PIL import Image
import json, hashlib

for city,info in json.loads(Path('catalog.json').read_text())['cities'].items():
    dest=Path('previews')/city/'atlas'
    dest.mkdir(exist_ok=True,parents=True)
    tiles={}
    for p in info['parts']:
        x,y=map(int,p['block'].split('-'))
        root=Path('data')/info['batch']/('pair-'+p['block'])
        directory=root/'imagery'
        z,c,r,n,sha=(directory/'tiles.index').read_text().splitlines()[0].split()
        if (z,c,r)!=('0','0','0'):
            raise ValueError('unexpected root')
        with (directory/'imagery.pack').open('rb') as f:
            data=f.read(int(n))
        if hashlib.sha256(data).hexdigest()!=sha:
            raise ValueError(p['id'])
        img=Image.open(BytesIO(data)).convert('RGB')
        mask=Image.open(root/'coverage.png').convert('L').point(lambda a:255 if a else 0)
        img.paste((7,16,23),mask=mask.resize((256,256),Image.Resampling.BOX).point(lambda a:255-a))
        tiles[x,15-y]=img
    for z in range(3,-1,-1):
        merged={}
        for (x,y),tile in tiles.items():
            parent=merged.setdefault((x//2,y//2),Image.new('RGB',(256,256),(7,16,23)))
            parent.paste(tile.resize((128,128),Image.Resampling.BOX),(128*(x%2),128*(y%2)))
        for (x,y),tile in merged.items():
            tile.save(dest/f'{z}-{x}-{y}.jpg',quality=92)
        tiles=merged
    print(city,len(list(dest.glob('*.jpg'))))
