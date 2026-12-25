import getpass
import hashlib
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.parse import unquote, urlparse

from nacl.secret import SecretBox
from nacl.exceptions import CryptoError


def box(passphrase):
    if len(passphrase) < 32:
        raise ValueError('A strong backup passphrase is required')
    return SecretBox(hashlib.sha256(passphrase.encode()).digest())


def backup(output):
    url = urlparse(os.environ['NEON_BACKUP_URL'])
    if url.scheme not in ('postgres', 'postgresql') or not url.hostname or not url.username or not url.password:
        raise ValueError('A valid PostgreSQL connection is required')
    cipher = box(os.environ['BACKUP_PASSPHRASE'])
    env = dict(os.environ, PGHOST=url.hostname, PGPORT=str(url.port or 5432),
               PGDATABASE=unquote(url.path.lstrip('/')), PGUSER=unquote(url.username),
               PGPASSWORD=unquote(url.password), PGSSLMODE='require', PGCONNECT_TIMEOUT='30')
    dump_bin = os.environ.get('PG_DUMP_BIN')
    restore_bin = os.environ.get('PG_RESTORE_BIN')
    docker = ['docker', 'run', '--rm']
    for key in ('PGHOST', 'PGPORT', 'PGDATABASE', 'PGUSER', 'PGPASSWORD', 'PGSSLMODE', 'PGCONNECT_TIMEOUT'):
        docker.extend(['--env', key])
    dump = [dump_bin] if dump_bin else docker + ['postgres:17', 'pg_dump']
    restore = [restore_bin] if restore_bin else ['docker', 'run', '--rm', '-i', 'postgres:17', 'pg_restore']
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / 'database.dump'
        with path.open('wb') as f:
            subprocess.run(dump + ['--format=custom', '--no-owner', '--no-acl'],
                           env=env, stdout=f, stderr=subprocess.PIPE, check=True)
        with path.open('rb') as f:
            subprocess.run(restore + ['--list'], stdin=f, stdout=subprocess.DEVNULL,
                           stderr=subprocess.PIPE, check=True)
        data = path.read_bytes()
        encrypted = cipher.encrypt(data)
        if cipher.decrypt(encrypted) != data:
            raise ValueError('Backup verification failed')
        Path(output).write_bytes(encrypted)
    print('Encrypted backup created and verified.')


def decrypt(path, output):
    passphrase = os.environ.get('BACKUP_PASSPHRASE') or getpass.getpass('Backup passphrase: ')
    data = box(passphrase).decrypt(Path(path).read_bytes())
    with open(output, 'xb') as f:
        os.chmod(output, 0o600)
        f.write(data)
    print('Backup decrypted.')


if __name__ == '__main__':
    try:
        if len(sys.argv) == 3 and sys.argv[1] == 'backup':
            backup(sys.argv[2])
        elif len(sys.argv) == 4 and sys.argv[1] == 'decrypt':
            decrypt(sys.argv[2], sys.argv[3])
        else:
            raise ValueError('Usage: backup_neon.py backup OUTPUT | decrypt INPUT OUTPUT')
    except (KeyError, ValueError, OSError, CryptoError, subprocess.CalledProcessError) as error:
        print('Backup operation failed:', type(error).__name__, file=sys.stderr)
        sys.exit(1)
