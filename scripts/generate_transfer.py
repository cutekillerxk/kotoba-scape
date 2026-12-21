"""Render listening exercises with the same incremental checks as card clips.

python scripts/generate_transfer.py src/listen.json src/transfer --audit docs/transfer-audit.json --resume
"""
from generate import main

if __name__ == '__main__':
    main(transfer=True)
