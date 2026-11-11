"""Bounded private disk cache of immutable, hash-verified cloud objects.

Callers must authenticate and fetch the current RLS-protected manifest before
looking up an object. Keys include project URL, verified owner and object path.
"""
from collections import OrderedDict
import hashlib
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory
import time


class WorkspaceCache:
    def __init__(self, max_bytes=128 * 1024 * 1024, ttl=600):
        self.max_bytes = max_bytes
        self.ttl = ttl
        self.directory = None
        self.entries = OrderedDict()
        self.size = 0

    def key(self, project, owner, storage_path, digest):
        return hashlib.sha256('\0'.join((project, owner, storage_path, digest)).encode()).hexdigest()

    def remove(self, key):
        path, size, _ = self.entries.pop(key)
        self.size -= size
        path.unlink(missing_ok=True)

    def prune(self):
        now = time.monotonic()
        for key, (_, _, touched) in list(self.entries.items()):
            if now - touched >= self.ttl:
                self.remove(key)

    def restore(self, key, target):
        self.prune()
        entry = self.entries.get(key)
        if entry is None:
            return False
        path, size, _ = entry
        if not path.is_file():
            self.remove(key)
            return False
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
        self.entries[key] = (path, size, time.monotonic())
        self.entries.move_to_end(key)
        return True

    def store(self, key, content):
        self.prune()
        if len(content) > self.max_bytes:
            return
        if key in self.entries:
            self.remove(key)
        while self.entries and self.size + len(content) > self.max_bytes:
            self.remove(next(iter(self.entries)))
        if self.directory is None:
            self.directory = TemporaryDirectory(prefix='mimo-private-cache-')
        path = Path(self.directory.name) / key
        path.write_bytes(content)
        self.entries[key] = (path, len(content), time.monotonic())
        self.size += len(content)

    def close(self):
        self.entries.clear()
        self.size = 0
        if self.directory is not None:
            self.directory.cleanup()
            self.directory = None


object_cache = WorkspaceCache()
