"""Validate copies of Jasmine memory databases without opening the live profile."""
from pathlib import Path, PurePosixPath
import shutil
import sqlite3
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile


def check_database_backups(archive):
    checked = 0
    with ZipFile(archive) as package:
        names = set(package.namelist())
        for name in names:
            parts = PurePosixPath(name).parts
            if not parts or parts[0] != 'jasmine_ai' or parts[-1] != 'memory.db':
                continue
            if len(parts) != 2 and not (len(parts) == 4 and parts[1] == 'memory'):
                continue
            with TemporaryDirectory(prefix='jasmine-verify-') as tmp:
                db = Path(tmp) / 'memory.db'
                for suffix in ('', '-wal', '-journal'):
                    if name + suffix in names:
                        with package.open(name + suffix) as src, Path(str(db) + suffix).open('xb') as dst:
                            shutil.copyfileobj(src, dst)
                if not db.stat().st_size:
                    raise ValueError('Empty memory database')
                conn = sqlite3.connect(db)
                try:
                    conn.execute('PRAGMA trusted_schema=OFF')
                    if conn.execute('PRAGMA quick_check').fetchall() != [('ok',)]:
                        raise ValueError('Memory database failed quick_check')
                finally:
                    conn.close()
                checked += 1
    print(f'Checked {checked} isolated memory database copies.')


if __name__ == '__main__':
    check_database_backups(sys.argv[1])
