/**
 * Дамп изменений исходников ui-refactoring/core между двумя ветками git.
 *
 * Использование:
 *   node core-diff-dump.js [ветка A] [ветка B]
 *   node core-diff-dump.js release/9.5.1 develop
 *
 * Ветка A — «было» (база, например релизная ветка), ветка B — «стало»
 * (самая свежая, из неё берётся содержимое файлов). Если аргументы не
 * переданы, берутся константы branchA и branchB ниже. Вместо ветки подойдёт
 * любой git-ref (тег, хеш коммита). Если локальной ветки нет, пробуется
 * origin/<ветка>.
 *
 * Сравниваются сами коммиты веток (tip-to-tip), напрямую из git: рабочая
 * копия не трогается, переключать ветки и коммитить изменения не нужно.
 *
 * Путь к папке core — константа coreDirectory. Она может быть и корнем
 * git-репозитория, и папкой внутри него. Пути в дампе
 * записываются относительно core.
 *
 * Сравнивается только то, что перечислено в comparedPaths (исходники и
 * package.json самого core) и
 * assetPaths (public/). Всё остальное в core игнорируется.
 *
 * Тесты не сравниваются и в дамп не попадают: папки test, tests, __tests__, __mocks__,
 * __snapshots__ и файлы *.test.* / *.spec.* / *.snap.
 *
 * README-файлы (README, README.md, readme.mdx, README.txt, ...) тоже не сравниваются и
 * в дамп не попадают.
 *
 * В начало дампа пишется сводка изменений:
 *   ##### ADDED:    — файл есть только в ветке B
 *   ##### MODIFIED: — файл есть в обеих, содержимое отличается
 *   ##### REMOVED:  — файл есть только в ветке A
 *
 * Для файлов из assetPaths (public/core-assets, public/fonts) пишется только
 * факт изменения, содержимое в дамп не кладётся:
 *   ##### ADDED (no content):    public/fonts/...
 *   ##### MODIFIED (no content): public/fonts/...
 *   ##### REMOVED:               public/fonts/...
 *
 * Дальше идёт содержимое добавленных и изменённых исходников из ветки B.
 *
 * Дамп ограничен по длине константой maxDumpLines (по умолчанию 10000 строк
 * на файл дампа, 0 — без ограничения). Содержимое одного файла никогда не
 * разрывается между дамп-файлами. Если дамп получился в несколько файлов,
 * к outputFile перед расширением добавляется .partN.
 *
 * Применить изменения к папке core: node restore.js .core_diff_dump.txt ./core --delete
 * (файлы public/ с пометкой «no content» restore.js не создаст и не обновит —
 * их нужно перенести вручную; удалённые удалит при --delete).
 */

import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';

// ----- Configuration ----------------------------------------------------------

const coreDirectory = './ui-refactoring/core'; // the core folder: a git repository or a folder inside one

const branchA = process.argv[2] || 'release/9.5.1'; // before: the base
const branchB = process.argv[3] || 'develop'; // after: the latest, file content is taken from it

const outputFile = '.core_diff_dump.txt';
const maxDumpLines = 10000; // 0 = no limit

// Paths are relative to coreDirectory. Sources: content goes into the dump.
const comparedPaths = [
    'src/api',
    'src/components',
    'src/constants',
    'src/hocs',
    'src/hooks',
    'src/internal',
    'src/layouts',
    'src/navigations',
    'src/pages',
    'src/table',
    'src/types',
    'src/utils',
    'src/widgets',
    'src/index.ts',
    'package.json',
];

// Assets: only the fact of a change is reported, content is never dumped.
const assetPaths = ['public/core-assets', 'public/fonts'];

// Tests are neither compared nor dumped.
const testDirectories = ['test', 'tests', '__tests__', '__mocks__', '__snapshots__'];
const testFilePatterns = [/\.(test|spec)\.[^/.]+$/, /\.snap$/];

const excludedFileNames = ['.DS_Store', 'Thumbs.db'];

// README files are neither compared nor dumped.
const readmePattern = /^readme(\.(md|mdx|markdown|txt|rst))?$/i;

// ----- Helpers ----------------------------------------------------------------

function git(args, options = {}) {
    return execFileSync('git', ['-C', coreDirectory, ...args], {
        maxBuffer: 1024 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        ...options,
    });
}

function isBinary(content) {
    return content.subarray(0, Math.min(content.length, 8000)).includes(0);
}

function comparePaths(a, b) {
    return a.localeCompare(b, undefined, { numeric: true });
}

function countNewlines(buffer) {
    let count = 0;
    for (let i = 0; i < buffer.length; i += 1) {
        if (buffer[i] === 0x0a) {
            count += 1;
        }
    }
    return count;
}

// dump.txt -> dump.part1.txt, .core_diff_dump.txt -> .core_diff_dump.part1.txt
function buildPartFileName(filePath, partNumber) {
    const ext = path.extname(filePath);
    const base = filePath.slice(0, filePath.length - ext.length);
    return `${base}.part${partNumber}${ext}`;
}

const effectiveMaxLines = Number.isFinite(maxDumpLines) && maxDumpLines > 0 ? maxDumpLines : Infinity;

function isUnder(relativePath, roots) {
    return roots.some((root) => relativePath === root || relativePath.startsWith(`${root}/`));
}

function isAsset(relativePath) {
    return isUnder(relativePath, assetPaths);
}

function isExcluded(relativePath) {
    const segments = relativePath.split('/');
    const fileName = segments[segments.length - 1];
    if (excludedFileNames.includes(fileName) || readmePattern.test(fileName)) {
        return true;
    }
    // Assets are not source code: test-like names there are still assets.
    if (isAsset(relativePath)) {
        return false;
    }
    if (testFilePatterns.some((pattern) => pattern.test(fileName))) {
        return true;
    }
    return segments.slice(0, -1).some((segment) => testDirectories.includes(segment));
}

// Returns the commit hash for a branch name, trying origin/<name> as a fallback.
function resolveRef(name) {
    for (const candidate of [name, `origin/${name}`]) {
        try {
            const hash = git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${candidate}^{commit}`], { encoding: 'utf-8' }).trim();
            if (hash) {
                return { name: candidate, hash };
            }
        } catch (error) {
            // Try the next candidate
        }
    }
    console.error(`Branch '${name}' not found in ${coreDirectory} (also tried origin/${name}).`);
    process.exit(1);
}

// Returns Map<path relative to core, blob hash> for the compared paths at a commit.
function collectFiles(commitHash) {
    // Run from coreDirectory, ls-tree takes and prints paths relative to it.
    const output = git(['ls-tree', '-r', '-z', commitHash, '--', ...comparedPaths, ...assetPaths], {
        encoding: 'utf-8',
    });
    const files = new Map();

    for (const record of output.split('\0')) {
        if (!record) {
            continue;
        }
        const tabIndex = record.indexOf('\t');
        const [, type, hash] = record.slice(0, tabIndex).split(' ');
        const relativePath = record.slice(tabIndex + 1);

        // Submodule entries ('commit') cannot be read as files
        if (type !== 'blob') {
            continue;
        }

        if (!isExcluded(relativePath)) {
            files.set(relativePath, hash);
        }
    }

    return files;
}

function readBlob(hash) {
    return git(['cat-file', 'blob', hash]);
}

// ----- Comparing --------------------------------------------------------------

if (!fs.existsSync(coreDirectory)) {
    console.error(`Directory '${coreDirectory}' not found.`);
    process.exit(1);
}

try {
    git(['rev-parse', '--git-dir']);
} catch (error) {
    console.error(`'${coreDirectory}' is not inside a git repository.`);
    process.exit(1);
}

const refA = resolveRef(branchA);
const refB = resolveRef(branchB);

const filesA = collectFiles(refA.hash);
const filesB = collectFiles(refB.hash);

if (filesA.size === 0 && filesB.size === 0) {
    console.error(
        `None of the compared paths exist in '${refA.name}' or '${refB.name}' ` +
            `in '${coreDirectory}' — check coreDirectory.`,
    );
    process.exit(1);
}

const added = [];
const modified = [];
const removed = [...filesA.keys()].filter((p) => !filesB.has(p)).sort(comparePaths);

for (const relativePath of [...filesB.keys()].sort(comparePaths)) {
    if (!filesA.has(relativePath)) {
        added.push(relativePath);
    } else if (filesA.get(relativePath) !== filesB.get(relativePath)) {
        modified.push(relativePath);
    }
}

// ----- Writing the dump -------------------------------------------------------

function partHeader() {
    return Buffer.from(`##### DIFF DUMP: core ${refA.name}..${refB.name} #####\n`, 'utf-8');
}

function summaryLine(status, relativePath) {
    const label = status !== 'REMOVED' && isAsset(relativePath) ? `${status} (no content)` : status;
    return Buffer.from(`##### ${label}: ${relativePath} #####\n`, 'utf-8');
}

const summaryChunks = [
    partHeader(),
    ...added.map((p) => summaryLine('ADDED', p)),
    ...modified.map((p) => summaryLine('MODIFIED', p)),
    ...removed.map((p) => summaryLine('REMOVED', p)),
];
const summaryLines = summaryChunks.reduce((sum, chunk) => sum + countNewlines(chunk), 0);

// The summary lives only in the first batch; restore.js only ever reads it
// from the very start of the dump.
const batches = [];
let currentBatch = [...summaryChunks];
let currentBatchLines = summaryLines;
let currentBatchBaseLines = summaryLines;

function startNewBatch() {
    batches.push(currentBatch);
    const header = partHeader();
    currentBatch = [header];
    currentBatchLines = countNewlines(header);
    currentBatchBaseLines = currentBatchLines;
}

const addedPaths = new Set(added);
const dumpedPaths = [...added, ...modified].filter((p) => !isAsset(p)).sort(comparePaths);
let writtenCount = 0;

for (const relativePath of dumpedPaths) {
    let content;
    try {
        content = readBlob(filesB.get(relativePath));
    } catch (error) {
        console.error(`Failed to read ${relativePath} from ${refB.name}: ${error.message}`);
        continue;
    }

    const status = addedPaths.has(relativePath) ? 'added' : 'modified';
    const encoding = isBinary(content) ? 'base64' : 'text';
    const payload = encoding === 'base64' ? Buffer.from(content.toString('base64'), 'utf-8') : content;
    const header = Buffer.from(
        `##### FILE: ${relativePath} | ${payload.length} | ${encoding} | ${status} #####\n`,
        'utf-8',
    );
    const trailingNewline = Buffer.from('\n', 'utf-8');
    const entryLines = countNewlines(header) + countNewlines(payload) + countNewlines(trailingNewline);

    // Never split one file's content across two dump files: only roll over
    // to a new batch if the current one already holds at least one file.
    if (currentBatchLines > currentBatchBaseLines && currentBatchLines + entryLines > effectiveMaxLines) {
        startNewBatch();
    }

    currentBatch.push(header, payload, trailingNewline);
    currentBatchLines += entryLines;
    writtenCount += 1;
}

batches.push(currentBatch);

const assetChanges = [...added, ...modified, ...removed].filter(isAsset).length;
const totals =
    `${added.length} added, ${modified.length} modified, ${removed.length} removed` +
    (assetChanges > 0 ? ` (${assetChanges} of them in public/, listed without content)` : '');

console.log(`Comparing core: ${refA.name} (${refA.hash.slice(0, 8)}) -> ${refB.name} (${refB.hash.slice(0, 8)})`);

if (batches.length === 1) {
    fs.writeFileSync(outputFile, Buffer.concat(batches[0]));
    console.log(`Saved ${writtenCount} files to ${outputFile}: ${totals}`);
} else {
    const partFiles = batches.map((batch, index) => {
        const partFile = buildPartFileName(outputFile, index + 1);
        fs.writeFileSync(partFile, Buffer.concat(batch));
        return partFile;
    });
    console.log(
        `Saved ${writtenCount} files across ${batches.length} dump files (max ${effectiveMaxLines} lines each): ` +
            `${partFiles.join(', ')} — ${totals}`,
    );
}
