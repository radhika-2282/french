#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const SECTION_RE = /^(\d+)-(.+\.html)$/;
const INCLUDE_RE = /^([ \t]*)@@include\(\s*(['"])(?:\.\/)?([^'"]+)\2\s*\)(.*)$/;
//test
function printHelp() {
  console.log(`Usage:
  node scripts/lesson.js add <lesson> <name> [--at <pos>] [--title "<heading>"] [--dry-run]
  node scripts/lesson.js list <lesson>

Examples:
  node scripts/lesson.js add 1 extra-practice --at 5
  node scripts/lesson.js add lesson2 "time quiz" --at 3 --title "Time Quiz"
  node scripts/lesson.js add 1 bonus-song --dry-run
  node scripts/lesson.js list 1

Options:
  --at, -p <pos>       1-based position to insert at (default: append at end)
  --title, -t <text>   Heading text for the new section's <h2> (default: from <name>)
  --dry-run            Preview changes without modifying files
  --help, -h           Show this help message`);
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {
    at: null,
    title: null,
    dryRun: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      flags.help = true;
    } else if (arg === '--dry-run') {
      flags.dryRun = true;
    } else if (arg === '--at' || arg === '-p') {
      const val = argv[++i];
      if (!val || !/^\d+$/.test(val)) {
        throw new Error(`Invalid value for ${arg}: expected a positive integer.`);
      }
      flags.at = Number.parseInt(val, 10);
    } else if (arg === '--title' || arg === '-t') {
      const val = argv[++i];
      if (!val) {
        throw new Error(`Missing value for ${arg}.`);
      }
      flags.title = val;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positionals.push(arg);
    }
  }

  return { command: positionals[0], args: positionals.slice(1), flags };
}

function resolveLessonDir(lessonArg) {
  const dirName = /^\d+$/.test(lessonArg) ? `lesson${lessonArg}` : lessonArg;
  const lessonDir = path.resolve(process.cwd(), dirName);
  const indexPath = path.join(lessonDir, 'index.html');

  if (!fs.existsSync(lessonDir) || !fs.statSync(lessonDir).isDirectory()) {
    throw new Error(`Lesson folder not found: ${dirName}`);
  }
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Lesson index.html not found: ${path.join(dirName, 'index.html')}`);
  }

  return { dirName, lessonDir, indexPath };
}

function getNumberedSections(lessonDir) {
  return fs
    .readdirSync(lessonDir)
    .map((filename) => {
      const match = filename.match(SECTION_RE);
      if (!match) return null;
      return {
        num: Number.parseInt(match[1], 10),
        padWidth: Math.max(2, match[1].length),
        rest: match[2],
        filename,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.num - b.num || a.filename.localeCompare(b.filename));
}

function formatNum(num, padWidth = 2) {
  return String(num).padStart(padWidth, '0');
}

function slugify(name) {
  const cleaned = name
    .replace(/\.html$/i, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!cleaned) {
    throw new Error(`Invalid section name: "${name}"`);
  }
  return cleaned;
}

function toTitle(slug) {
  return slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function buildSectionTemplate(title) {
  return `<!-- ${title} -->
<section class="content-section">
  <h2>${title}</h2>
  <p>Add your content here.</p>
</section>
`;
}

function updateIndexHtml(indexPath, renameMap, newFilename, anchorOldFilename) {
  const raw = fs.readFileSync(indexPath, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);

  let lastIncludeIdx = -1;
  let lastIncludeIndent = '      ';
  let insertIdx = -1;
  let insertIndent = '      ';

  const updatedLines = lines.map((line, idx) => {
    const match = line.match(INCLUDE_RE);
    if (!match) return line;

    const [, indent, quote, target, trailing] = match;
    lastIncludeIdx = idx;
    lastIncludeIndent = indent;

    if (target === anchorOldFilename && insertIdx === -1) {
      insertIdx = idx;
      insertIndent = indent;
    }

    const renamed = renameMap.get(target);
    if (!renamed) return line;

    return `${indent}@@include(${quote}./${renamed}${quote})${trailing}`;
  });

  const includeLine = `${insertIndent}@@include("./${newFilename}")`;

  if (insertIdx !== -1) {
    updatedLines.splice(insertIdx, 0, includeLine);
  } else if (lastIncludeIdx !== -1) {
    updatedLines.splice(lastIncludeIdx + 1, 0, `${lastIncludeIndent}@@include("./${newFilename}")`);
  } else {
    const mainCloseIdx = updatedLines.findIndex((line) => /<\/main>/i.test(line));
    if (mainCloseIdx === -1) {
      throw new Error(`Could not find an @@include block or </main> tag in ${indexPath}`);
    }
    updatedLines.splice(mainCloseIdx, 0, `    @@include("./${newFilename}")`);
  }

  return updatedLines.join(eol);
}

function listSections(lessonArg) {
  if (!lessonArg) {
    throw new Error('Missing <lesson> argument. Example: list 1');
  }
  const { dirName, lessonDir } = resolveLessonDir(lessonArg);
  const sections = getNumberedSections(lessonDir);

  console.log(`${dirName} (${sections.length} numbered sections):`);
  if (sections.length === 0) {
    console.log('  (none)');
    return;
  }
  for (const sec of sections) {
    console.log(`  ${formatNum(sec.num, sec.padWidth)} -> ${sec.filename}`);
  }
}

function addSection(args, flags) {
  const [lessonArg, nameArg] = args;
  if (!lessonArg || !nameArg) {
    throw new Error('Missing arguments. Usage: add <lesson> <name> [--at <pos>]');
  }

  const { dirName, lessonDir, indexPath } = resolveLessonDir(lessonArg);
  const sections = getNumberedSections(lessonDir);
  const maxPos = sections.length > 0 ? sections[sections.length - 1].num : 0;
  const insertPos = flags.at ?? maxPos + 1;

  if (insertPos < 1 || insertPos > maxPos + 1) {
    throw new Error(`Position --at ${insertPos} is out of range (1..${maxPos + 1}).`);
  }

  const slug = slugify(nameArg);
  const padWidth = Math.max(2, ...sections.map((s) => s.padWidth), String(maxPos + 1).length);
  const newFilename = `${formatNum(insertPos, padWidth)}-${slug}.html`;
  const title = flags.title ?? toTitle(slug);

  const toShift = sections.filter((s) => s.num >= insertPos);
  const renameMap = new Map();
  const renames = [];

  // Process descending so renaming never collides with an existing file.
  for (let i = toShift.length - 1; i >= 0; i--) {
    const sec = toShift[i];
    const nextFilename = `${formatNum(sec.num + 1, padWidth)}-${sec.rest}`;
    renameMap.set(sec.filename, nextFilename);
    renames.push({ from: sec.filename, to: nextFilename });
  }

  // Anchor right before the first shifted section so the new include lands in order.
  const anchorOldFilename = toShift.length > 0 ? toShift[0].filename : null;
  const nextIndexContent = updateIndexHtml(indexPath, renameMap, newFilename, anchorOldFilename);

  if (flags.dryRun) {
    console.log(`[dry-run] Lesson: ${dirName}`);
    if (renames.length > 0) {
      console.log('Renames:');
      for (const r of renames) {
        console.log(`  ${r.from} -> ${r.to}`);
      }
    }
    console.log(`Create: ${newFilename} (title: "${title}")`);
    console.log(`Update: ${path.join(dirName, 'index.html')}`);
    return;
  }

  for (const r of renames) {
    fs.renameSync(path.join(lessonDir, r.from), path.join(lessonDir, r.to));
  }

  const newFilePath = path.join(lessonDir, newFilename);
  if (fs.existsSync(newFilePath)) {
    throw new Error(`Target file already exists: ${newFilename}`);
  }

  fs.writeFileSync(newFilePath, buildSectionTemplate(title), 'utf8');
  fs.writeFileSync(indexPath, nextIndexContent, 'utf8');

  console.log(`Added ${path.join(dirName, newFilename)} at position ${insertPos}.`);
  if (renames.length > 0) {
    console.log(`Shifted ${renames.length} section(s) and updated ${path.join(dirName, 'index.html')}.`);
  } else {
    console.log(`Updated ${path.join(dirName, 'index.html')}.`);
  }
}

try {
  const { command, args, flags } = parseArgs(process.argv.slice(2));
  if (flags.help || !command || command === 'help') {
    printHelp();
    process.exit(0);
  }

  if (command === 'list') {
    listSections(args[0]);
  } else if (command === 'add') {
    addSection(args, flags);
  } else {
    throw new Error(`Unknown command: ${command}`);
  }
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
