#!/usr/bin/env node
// Generates a frontend's api.ts / metadata.ts from the backends' LOCAL code, no stand needed.
//
//   generate.mjs front <front-repo> [service-name ...]   regenerate the front's clients
//   generate.mjs spec <backend> [group ...]              only export the OpenAPI documents
//
// <front-repo> and <backend> are folder names in the workspace or paths
// (app-knowledge-ext, usc-request-catalog[-ext]). The workspace is $CODEGEN_WORKSPACE or
// ~/Desktop/cssupportchat. Nothing is written to a repo except src/entities/<service>.
//
// How: a copy of the backend gets one test that boots the application and saves
// /v3/api-docs/<group>; the front's own generator (its openapi-rtk-codegen.config.json, the
// version from its package.json) then reads that file instead of the stand url, in a copy of
// the front, followed by eslint --fix and prettier. Requires install-stubs.sh to have run.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const workspace = process.env.CODEGEN_WORKSPACE ?? path.join(os.homedir(), 'Desktop/cssupportchat')
const cache = path.join(here, '.cache')
const javaHome = process.env.JAVA_HOME ?? '/opt/homebrew/opt/openjdk@21'
const testPackageDir = 'src/test/java/ru/sber/cs/unified/support/chat/web'
const lintPackages = /^(eslint|prettier|typescript|@uvarovag\/.+)$/

const run = (cmd, args, options = {}) =>
    execFileSync(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'], ...options })

const fail = (message) => {
    console.error(`error: ${message}`)
    process.exit(1)
}

const resolveRepo = (name) => {
    const candidates = [name, path.join(workspace, name), path.join(workspace, `${name}-ext`)]
    const found = candidates.find((dir) => fs.existsSync(path.join(dir, '.git')))
    return found ? path.resolve(found) : fail(`repository not found: ${name}`)
}

const copyRepo = (from, to, excludes) => {
    fs.mkdirSync(to, { recursive: true })
    run('rsync', ['-a', '--delete', ...excludes.flatMap((e) => ['--exclude', e]), `${from}/`, `${to}/`])
}

/** Boots the backend from a copy of its working tree and saves the given springdoc groups. */
const exportSpecs = (backendDir, groups) => {
    const name = path.basename(backendDir).replace(/-ext$/, '')
    const copy = path.join(cache, 'backends', name)
    const out = path.join(cache, 'specs', name)
    copyRepo(backendDir, copy, ['target', '.git'])
    const withDatabase = fs.readFileSync(path.join(copy, 'pom.xml'), 'utf8').includes('embedded-postgres')
    const template = withDatabase ? 'OpenApiExportTest.java' : 'OpenApiExportNoDatabaseTest.java'
    fs.mkdirSync(path.join(copy, testPackageDir), { recursive: true })
    fs.copyFileSync(
        path.join(here, 'export-test', template),
        path.join(copy, testPackageDir, 'OpenApiExportTest.java')
    )
    // Settings a deployment must supply (no default in application.yaml): a dead address, so the
    // context starts and nothing is really called. The database ones come from the embedded one.
    const settings = fs.readFileSync(path.join(copy, 'src/main/resources/application.yaml'), 'utf8')
    const deadEnv = Object.fromEntries(
        [...settings.matchAll(/\$\{([A-Z][A-Z0-9_]*)\}/g)]
            .map((m) => m[1])
            .filter((name) => !name.startsWith('DATABASE_') && !(name in process.env))
            .map((name) => [name, 'http://127.0.0.1:1'])
    )
    fs.rmSync(out, { recursive: true, force: true })
    console.log(`\n== ${name}: exporting ${groups.join(', ')} from ${backendDir}`)
    const log = path.join(cache, `${name}.log`)
    try {
        execFileSync(
            'mvn',
            [
                '-o',
                '-q',
                'test',
                '-Dtest=OpenApiExportTest',
                '-Dsurefire.failIfNoSpecifiedTests=false',
                '-Dspotless.check.skip',
                '-Dcheckstyle.skip',
                `-Dopenapi.groups=${groups.join(',')}`,
                `-Dopenapi.out=${out}`,
            ],
            { cwd: copy, env: { ...process.env, ...deadEnv, JAVA_HOME: javaHome }, stdio: ['ignore', fs.openSync(log, 'w'), 'inherit'] }
        )
    } catch {
        fail(`${name} did not start, see ${log}`)
    }
    return Object.fromEntries(groups.map((group) => [group, path.join(out, `${group}.json`)]))
}

/** node_modules with the front's own lint tools and generator, installed once per version set. */
const frontTools = (frontDir) => {
    const pkg = JSON.parse(fs.readFileSync(path.join(frontDir, 'package.json'), 'utf8'))
    const devDependencies = Object.fromEntries(
        Object.entries(pkg.devDependencies ?? {}).filter(([name]) => lintPackages.test(name))
    )
    const key = createHash('sha1').update(JSON.stringify(devDependencies)).digest('hex').slice(0, 12)
    const dir = path.join(cache, 'tools', key)
    if (!fs.existsSync(path.join(dir, 'node_modules'))) {
        console.log(`\n== installing lint tools and generator (${key})`)
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(
            path.join(dir, 'package.json'),
            JSON.stringify({ name: 'local-codegen-tools', private: true, type: 'module', devDependencies }, null, 4)
        )
        run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: dir })
    }
    return path.join(dir, 'node_modules')
}

/**
 * The adapter builds every x-meta with Map.of, whose key order changes with each JVM start. Keep
 * the order of the metadata.ts committed at HEAD, so a run does not rewrite every such line.
 */
const withStableMetaOrder = (specFile, metadataFile) => {
    let committed = ''
    try {
        const repo = execFileSync('git', ['-C', path.dirname(metadataFile), 'rev-parse', '--show-toplevel'], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
        }).trim()
        committed = execFileSync('git', ['-C', repo, 'show', `HEAD:${path.relative(repo, metadataFile)}`], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'ignore'],
            maxBuffer: 64 * 1024 * 1024,
        })
    } catch {
        // No committed metadata yet: the default order below.
    }
    const found = /'x-meta':\s*\{([^}]*)\}/.exec(committed)
    const order = found ? [...found[1].matchAll(/(\w+)\s*:/g)].map((m) => m[1]) : ['sortable', 'filterable', 'searchable']
    const reorder = (node) => {
        if (Array.isArray(node)) return node.map(reorder)
        if (node === null || typeof node !== 'object') return node
        return Object.fromEntries(
            Object.entries(node).map(([key, value]) => {
                if (key !== 'x-meta' || value === null || typeof value !== 'object') return [key, reorder(value)]
                const keys = [...order.filter((k) => k in value), ...Object.keys(value).filter((k) => !order.includes(k))]
                return [key, Object.fromEntries(keys.map((k) => [k, value[k]]))]
            })
        )
    }
    const ordered = specFile.replace(/\.json$/, '.ordered.json')
    fs.writeFileSync(ordered, JSON.stringify(reorder(JSON.parse(fs.readFileSync(specFile, 'utf8')))))
    return ordered
}

const generateFront = (frontName, only) => {
    const frontDir = resolveRepo(frontName)
    const config = JSON.parse(fs.readFileSync(path.join(frontDir, 'openapi-rtk-codegen.config.json'), 'utf8'))
    const services = config.services.filter((service) => only.length === 0 || only.includes(service.name))
    if (services.length === 0) fail(`no such service in the config: ${only.join(', ')}`)

    const targets = services.map((service) => {
        const match = /\/backend\/([^/]+)\/api-doc\/([^/?#]+)/.exec(service.url)
        if (!match) fail(`${service.name}: cannot tell the backend from ${service.url}`)
        return { ...service, backend: match[1], group: match[2] }
    })
    const groupsByBackend = Map.groupBy(targets, (target) => target.backend)
    const specs = new Map()
    for (const [backend, list] of groupsByBackend) {
        specs.set(backend, exportSpecs(resolveRepo(backend), [...new Set(list.map((target) => target.group))]))
    }

    const copy = path.join(cache, 'fronts', path.basename(frontDir))
    copyRepo(frontDir, copy, ['node_modules', 'dist', '.git'])
    fs.rmSync(path.join(copy, 'node_modules'), { recursive: true, force: true })
    fs.symlinkSync(frontTools(frontDir), path.join(copy, 'node_modules'))
    const bin = (tool) => path.join(copy, 'node_modules/.bin', tool)

    for (const target of targets) {
        console.log(`\n== ${target.name}: generating from the local ${target.backend} (${target.group})`)
        const entity = path.join(config.output, target.name)
        const spec = withStableMetaOrder(
            specs.get(target.backend)[target.group],
            path.join(frontDir, entity, 'metadata/metadata.ts')
        )
        run(bin('openapi-rtk-codegen'), ['--name', target.name, '--url', spec], { cwd: copy })
        // Generated code must not fail the run on a rule eslint cannot fix by itself.
        try {
            run(bin('eslint'), [`${entity}/**/*.ts`, '--fix'], { cwd: copy })
        } catch {
            console.warn(`${target.name}: eslint left problems above`)
        }
        run(bin('prettier'), ['--write', '--log-level=warn', `${entity}/**/*.ts`], { cwd: copy })
        run('rsync', ['-a', `${path.join(copy, entity)}/`, `${path.join(frontDir, entity)}/`])
    }
    console.log(`\ndone: ${frontDir}`)
    run('git', ['-C', frontDir, 'status', '--short'])
}

const [command, target, ...rest] = process.argv.slice(2)
if (command === 'front' && target) {
    generateFront(target, rest)
} else if (command === 'spec' && target) {
    const files = exportSpecs(resolveRepo(target), rest.length > 0 ? rest : ['ui'])
    console.log(Object.values(files).join('\n'))
} else {
    console.log('usage:\n  generate.mjs front <front-repo> [service-name ...]\n  generate.mjs spec <backend> [group ...]')
    process.exit(command ? 1 : 0)
}
