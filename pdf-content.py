import json
import sys
from pathlib import Path

import fitz


source, target, index, image_limit = sys.argv[1:]
with fitz.open(source, filetype="pdf") as document:
    pages = [page.get_text() for page in document[:80]]
    text = "\n\n".join(pages).strip()
    images = []
    if len(text) < 45:
        for number, page in enumerate(document[:min(4, int(image_limit))]):
            output = Path(target) / f"pdf-{index}-{number}.png"
            scale = min(2, 1400 / max(page.rect.width, page.rect.height))
            page.get_pixmap(matrix=fitz.Matrix(scale, scale)).save(output)
            images.append(str(output))
    print(json.dumps({"text": text[:40000], "images": images}, ensure_ascii=True))
