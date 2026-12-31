import { execFileSync } from 'node:child_process';
import { lstat, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PERSIST_ROOT = path.join(ROOT, 'persist');
const DATA_ROOT = path.join(PERSIST_ROOT, 'data');
const CHAT_DIRECTORIES = ['chats', 'group chats'];
const GIT_PATHS = ['data/*/chats/', 'data/*/group chats/'];
const POLL_INTERVAL_MS = 1000;
const QUIET_PERIOD_MS = 2000;

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function getSnapshot() {
    const entries = [];

    async function visitChatDirectory(directory, relativeDirectory) {
        let stats;
        try {
            stats = await lstat(directory, { bigint: true });
        } catch (error) {
            if (error.code === 'ENOENT') {
                return;
            }
            throw error;
        }

        if (!stats.isDirectory()) {
            return;
        }

        entries.push(`${relativeDirectory}:${stats.mode}:${stats.size}:${stats.mtimeNs}`);

        let names;
        try {
            names = await readdir(directory);
        } catch (error) {
            if (error.code === 'ENOENT') {
                return;
            }
            throw error;
        }

        for (const name of names) {
            const fullPath = path.join(directory, name);
            const relativePath = path.join(relativeDirectory, name);
            try {
                stats = await lstat(fullPath, { bigint: true });
            } catch (error) {
                if (error.code === 'ENOENT') {
                    continue;
                }
                throw error;
            }

            entries.push(`${relativePath}:${stats.mode}:${stats.size}:${stats.mtimeNs}`);
            if (stats.isDirectory()) {
                await visitChatDirectory(fullPath, relativePath);
            }
        }
    }

    let users;
    try {
        users = await readdir(DATA_ROOT, { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') {
            return '';
        }
        throw error;
    }

    for (const user of users) {
        if (!user.isDirectory()) {
            continue;
        }

        for (const directory of CHAT_DIRECTORIES) {
            await visitChatDirectory(
                path.join(DATA_ROOT, user.name, directory),
                path.join('data', user.name, directory),
            );
        }
    }

    return entries.sort().join('\n');
}

function initializeGitRepository() {
    execFileSync('git', ['init', '--quiet'], { cwd: PERSIST_ROOT, stdio: 'inherit' });
    execFileSync('git', ['config', '--local', 'user.name', 'Luker Chat Backup'], {
        cwd: PERSIST_ROOT,
        stdio: 'inherit',
    });
    execFileSync('git', ['config', '--local', 'user.email', 'luker-chat-backup@localhost'], {
        cwd: PERSIST_ROOT,
        stdio: 'inherit',
    });
}

function hasPendingChanges() {
    return execFileSync('git', [
        'status',
        '--porcelain=v1',
        '--untracked-files=all',
        '--',
        ...GIT_PATHS,
    ], {
        cwd: PERSIST_ROOT,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
    }).length > 0;
}

function commitChanges() {
    execFileSync('git', ['add', '--all', '--', ...GIT_PATHS], {
        cwd: PERSIST_ROOT,
        stdio: 'inherit',
    });

    execFileSync('git', [
        'commit',
        '--only',
        '-m',
        `Auto-backup chat files (${new Date().toISOString()})`,
        '--',
        ...GIT_PATHS,
    ], {
        cwd: PERSIST_ROOT,
        stdio: 'inherit',
    });
}

async function main() {
    await mkdir(PERSIST_ROOT, { recursive: true });
    initializeGitRepository();

    let previousSnapshot = await getSnapshot();
    let lastChangeAt = hasPendingChanges() ? Date.now() : null;

    console.log(`Watching user chat directories under ${DATA_ROOT}. Press Ctrl+C to stop.`);

    while (true) {
        await sleep(POLL_INTERVAL_MS);
        const snapshot = await getSnapshot();

        if (snapshot !== previousSnapshot) {
            previousSnapshot = snapshot;
            lastChangeAt = Date.now();
            continue;
        }

        if (lastChangeAt !== null && Date.now() - lastChangeAt >= QUIET_PERIOD_MS) {
            if (hasPendingChanges()) {
                commitChanges();
            }

            previousSnapshot = await getSnapshot();
            lastChangeAt = hasPendingChanges() ? Date.now() : null;
        }
    }
}

main().catch((error) => {
    console.error('Persistent chat watcher stopped:', error.message);
    process.exitCode = 1;
});
