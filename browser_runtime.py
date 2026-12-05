"""Shared discovery of installed Chromium-family browsers; no downloads."""
import os
from pathlib import Path
import shutil

from playwright.sync_api import Error as PlaywrightError


def launch_local_browser(playwright, logger=None):
    candidates = [{'channel': 'chrome'}, {'channel': 'msedge'}]
    paths = [os.environ.get('PDF_BROWSER_PATH'),
             '/Applications/Chromium.app/Contents/MacOS/Chromium',
             shutil.which('chromium'), shutil.which('chromium-browser'),
             shutil.which('google-chrome'), shutil.which('microsoft-edge')]
    candidates.extend({'executable_path': path} for path in paths
                      if path and Path(path).is_file())
    for options in candidates:
        try:
            browser = playwright.chromium.launch(headless=True, **options)
        except PlaywrightError:
            continue
        if logger is not None:
            logger.info('PDF renderer: %s', next(iter(options.values())))
        return browser
    return None
