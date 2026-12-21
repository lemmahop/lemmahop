"""Desktop course extraction. Only the preview text leaves the temporary folder."""
import base64
import shutil
import ipaddress
import json
import os
import re
import secrets
import socket
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, build_opener


def public(url):
    u = urlsplit(url)
    if u.scheme != 'https' or not u.hostname or u.username or u.password or u.port not in (443, None):
        raise ValueError('Enter a public HTTPS URL.')
    for entry in socket.getaddrinfo(u.hostname, 443):
        if not ipaddress.ip_address(entry[4][0]).is_global:
            raise ValueError('Private network addresses are unsupported.')
    return u.hostname


class Redirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        public(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class Article(HTMLParser):
    def __init__(self):
        super().__init__()
        self.skip = 0
        self.chunks = []

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style', 'noscript', 'svg', 'template'):
            self.skip += 1
        if not self.skip and tag in ('p', 'br', 'li', 'div', 'h1', 'h2', 'h3'):
            self.chunks.append('\n')

    def handle_endtag(self, tag):
        if tag in ('script', 'style', 'noscript', 'svg', 'template'):
            self.skip = max(0, self.skip - 1)

    def handle_data(self, data):
        if not self.skip:
            self.chunks.append(data)


def run(*args):
    result = subprocess.run(args, stdin=subprocess.DEVNULL, capture_output=True, timeout=3600)
    if result.returncode:
        raise ValueError(f'{args[0]} failed or was cancelled. Check source and permissions.')
    return result.stdout.decode('utf8', errors='replace').strip(' \t\n\r')


def transcribe(path, folder):
    model = os.environ.get('WHISPER_MODEL')
    if not model or not Path(model).is_file():
        raise ValueError('Set WHISPER_MODEL to a local whisper.cpp ggml model and restart.')
    audio = folder / 'audio.wav'
    run('ffmpeg', '-nostdin', '-loglevel', 'error', '-protocol_whitelist', 'file,pipe',
        '-i', path, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', audio)
    run('whisper-cli', '-m', model, '-l', 'auto', '-otxt', '-f', audio)
    return (folder / 'audio.wav.txt').read_text()


def extract(kind, source, folder):
    if kind == 'website':
        name = public(source)
        with build_opener(ProxyHandler({}), Redirect()).open(source, timeout=20) as response:
            data = response.read(5000001)
            if len(data) > 5000000 or response.headers.get_content_type() not in ('text/html','text/plain'):
                raise ValueError('Use a text or HTML page under 5 MB.')
            html = data.decode(response.headers.get_content_charset() or 'utf8', errors='replace')
        article = Article()
        article.feed(html)
        return name, source + '\n\n' + '\n'.join(' '.join(s.split()) for s in ''.join(article.chunks).splitlines() if s.strip())
    if kind == 'youtube':
        if public(source) not in ('www.youtube.com','youtube.com','m.youtube.com','youtu.be'):
            raise ValueError('Enter a YouTube video URL.')
        args = ['yt-dlp','--ignore-config','--no-playlist','--no-progress','--no-cache-dir',
                '-o',str(folder/'lecture.%(ext)s')]
        run(*args,'--skip-download','--write-info-json','--write-subs','--write-auto-subs',
            '--sub-langs','en,en-orig,de','--sub-format','json3','--',source)
        name = json.loads((folder/'lecture.info.json').read_text())['title']
        subs = sorted(folder.glob('*.json3'),key=lambda p: '.en' not in p.name)
        if subs:
            events = json.loads(subs[0].read_text())['events']
            lines = {}
            for event in events:
                minute = int(event.get("tStartMs", 0)) // 60000
                line = ' '.join(s.get("utf8", "") for s in event.get("segs", [])).strip()
                if line:
                    lines.setdefault(minute, []).append(line)
            text = '\n'.join(f"[{m//60:02}:{m%60:02}:00] " + ' '.join(' '.join(rows).split())
                             for m, rows in lines.items())
        else:
            if not os.environ.get('WHISPER_MODEL'):
                raise ValueError('No matching captions. Configure WHISPER_MODEL for transcription.')
            run(*args,'-f','bestaudio/best','--',source)
            text = transcribe(next(p for p in folder.iterdir() if p.suffix != '.json'), folder)
        return name, text
    raise ValueError('Unsupported source.')


def preview(title, text):
    clean = re.sub(r'\n{3,}', '\n\n', text.strip())
    if not clean:
        raise ValueError('No readable text. Scanned PDFs require OCR.')
    if len(clean.encode()) > 1000000:
        raise ValueError('Source exceeds 1 MB of extracted text. Split it first.')
    return dict(name=title, text=clean)


def slides(path, folder):
    pages = run('pdftotext', '-enc', 'UTF-8', path, '-').split('\f')
    text = '\n'.join(f"[Slide {index}] " + ' '.join(page.split())
                     for index, page in enumerate(pages, 1) if page.strip())
    result = preview(path.stem, text)
    if shutil.which("pdftoppm"):
        folder.mkdir()
        try:
            run("pdftoppm", "-scale-to", "850", "-jpeg", "-jpegopt", "quality=68",
                "-l", "60", path, folder / "slide")
            thumbnails, size = {}, 0
            for file in sorted(folder.glob("slide-*.jpg")):
                data = base64.b64encode(file.read_bytes()).decode("ascii")
                size += len(data)
                if size > 1_500_000:
                    break
                thumbnails[int(file.stem.split("-")[-1])] = data
            if thumbnails:
                result["slides"] = thumbnails
        except (ValueError, OSError):
            pass
    return result


def files(kind, folder):
    separator = secrets.token_hex(16)
    if sys.platform == "darwin":
        selected = json.loads(run("osascript", "-l", "JavaScript", "-e",
            'const app=Application.currentApplication(); app.includeStandardAdditions=true; '
            'JSON.stringify(app.chooseFile({multipleSelectionsAllowed:true}).map(f=>String(f)))'))
    else:
        selected = run('zenity', '--file-selection', '--multiple', '--separator=' + separator,
                   '--title=Select course material').split(separator)
    if len(selected) > 25:
        raise ValueError('Select up to 25 files at a time.')
    results = []
    for index, filename in enumerate(selected):
        path = Path(filename)
        try:
            if not path.is_absolute() or not path.is_file():
                raise ValueError('Choose a local file.')
            if kind == 'pdf':
                results.append(slides(path, folder / str(index)))
                continue
            else:
                work = folder / str(index)
                work.mkdir()
                text = transcribe(path, work)
            results.append(preview(path.stem, text))
        except (ValueError, OSError, subprocess.TimeoutExpired) as error:
            results.append(dict(name=path.name, error=str(error)))
    return results


if __name__ == '__main__':
    try:
        with tempfile.TemporaryDirectory() as d:
            kind = sys.argv[1]
            source = sys.stdin.read().strip()
            result = (files(kind, Path(d)) if kind in ('pdf', 'media')
                      else preview(*extract(kind, source, Path(d))))
            if kind == "youtube":
                result["videoLink"] = source
            print(json.dumps(result, ensure_ascii=False))
    except Exception as error:
        sys.exit(str(error))
