"""Makes ComfyUI answer only to its own local names.

A website can point its own domain name at 127.0.0.1 and so reach programs on this PC through the
browser. Such requests carry the website's name in the Host header, and are refused here.
"""
from urllib.parse import urlsplit

from aiohttp import web

NODE_CLASS_MAPPINGS = {}
ALLOWED = {"localhost", "127.0.0.1", "::1"}


def is_local(host):
    try:
        return urlsplit(f"//{host or ''}").hostname in ALLOWED
    except ValueError:
        return False


@web.middleware
async def local_names_only(request, handler):
    if len(request.headers.getall("Host", [])) != 1 or not is_local(request.headers["Host"]):
        return web.Response(status=403, text="Open ComfyUI at 127.0.0.1 or localhost.")
    return await handler(request)


def protect(app):
    app.middlewares.insert(0, local_names_only)  # first, so nothing else handles the request before it


try:
    from server import PromptServer
except ImportError:  # imported outside ComfyUI, by the test
    PromptServer = None

if PromptServer is not None and getattr(PromptServer, "instance", None) is not None:
    protect(PromptServer.instance.app)
