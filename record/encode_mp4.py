import sys, json
import av
from PIL import Image

# Usage: encode_mp4.py <manifest.json> <out.mp4> <fps>
# manifest.json: { "frames": [[path, ts], ...], "width": W, "height": H }
manifest_path, out_path, fps = sys.argv[1], sys.argv[2], int(sys.argv[3])
m = json.load(open(manifest_path))
frames = m['frames']
w, h = m['width'], m['height']

container = av.open(out_path, mode='w', options={'movflags': 'faststart'})
stream = container.add_stream('libx264', rate=fps)
stream.width = w
stream.height = h
stream.pix_fmt = 'yuv420p'
stream.options = {'crf': '20', 'preset': 'medium'}

t0 = frames[0][1]
t_end = frames[-1][1]
total = max(1, int((t_end - t0) * fps) + 1)
idx = 0
cached_idx = -1
cached_vf = None

for k in range(total):
    t = t0 + k / fps
    while idx + 1 < len(frames) and frames[idx + 1][1] <= t:
        idx += 1
    if idx != cached_idx:
        im = Image.open(frames[idx][0]).convert('RGB')
        if im.size != (w, h):
            im = im.resize((w, h), Image.LANCZOS)
        cached_vf = av.VideoFrame.from_image(im)
        cached_idx = idx
    cached_vf.pts = k
    for p in stream.encode(cached_vf):
        container.mux(p)

for p in stream.encode():
    container.mux(p)
container.close()
print(f'Encoded {out_path} ({total} frames @ {fps}fps)')
