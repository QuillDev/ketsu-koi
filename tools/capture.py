"""Offline PNG output adapter for koi. The Blood player supplies the entire frame."""
import mimetypes
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


DIST = Path(__file__).resolve().parents[1] / 'dist'
ORIGIN = 'http://127.0.0.1'


def capture(game, state, destination):
    # Intercept every request. No server, persisted drafts, remote assets or user profile.
    def serve(route):
        url = urlsplit(route.request.url)
        key = url.path[1:] or 'index.html'
        path = DIST / key
        if url.netloc != '127.0.0.1' or path.parent != DIST or not path.is_file():
            return route.abort()
        if key == 'index.html':
            entry = """const emit = await start(window.readProject)
      window.captureRun = text => emit(54, 0, 0, text)"""
            host = path.read_text().replace('start().catch(onError)', entry)
            return route.fulfill(content_type='text/html', body=host)
        route.fulfill(path=path, content_type=mimetypes.guess_type(key)[0] or 'application/octet-stream')

    with sync_playwright() as host:
        browser = host.chromium.launch(channel='chrome', args=['--disable-gpu', '--mute-audio'])
        page = browser.new_page(viewport={'width': 1600, 'height': 900}, reduced_motion='reduce', service_workers='block')
        page.set_default_timeout(12000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('**/*', serve)
        page.expose_function('readProject', lambda: game)
        page.add_init_script('''
          window.pictures = []
          window.Image = class extends Image {
            constructor(...args) { super(...args); pictures.push(this) }
          }
        ''')
        page.goto(ORIGIN)
        page.wait_for_function('data => window.captureRun?.(data)', arg=state)
        page.evaluate('''async () => {
          await document.fonts.ready
          const frame = () => new Promise(requestAnimationFrame)
          let previous = -1
          while (previous !== pictures.length) {
            previous = pictures.length
            await frame(); await frame()
            await Promise.all(pictures.filter(img => img.src).map(img => img.decode()))
            await frame(); await frame()
          }
          const error = document.querySelector('#error')
          if (!error.hidden) throw Error(error.textContent)
        }''')
        if errors:
            raise RuntimeError(errors[0])
        png = page.screenshot(type='png')
        browser.close()
    with destination.open('xb') as out:
        out.write(png)


def main(cli, cmd, project, output, *steps):
    dest = Path(output)
    if dest.suffix.lower() != '.png' or dest.exists():
        print('choose a new .png file', file=sys.stderr)
        sys.exit(2)
    run = subprocess.run([cli, cmd, project, *steps], stdout=subprocess.PIPE, text=True)
    if run.returncode:
        sys.exit(run.returncode)
    try:
        capture(Path(project).read_text(), run.stdout, dest)
    except Exception as error:
        print(f'could not render: {error}', file=sys.stderr)
        sys.exit(2)


if __name__ == '__main__':
    main(*sys.argv[1:])
