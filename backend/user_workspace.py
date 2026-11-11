"""Request-scoped scratch space for the existing document/AI pipeline."""
from contextvars import ContextVar
from pathlib import Path

workspace_root: ContextVar[Path] = ContextVar('workspace_root')


class UserUploadDirectory:
    def __truediv__(self, name):
        root = workspace_root.get()
        target = (root / name).resolve()
        if not target.is_relative_to(root.resolve()):
            raise ValueError('Invalid workspace path')
        return target

    def is_dir(self):
        return workspace_root.get().is_dir()

    def iterdir(self):
        return workspace_root.get().iterdir()


uploads = UserUploadDirectory()
