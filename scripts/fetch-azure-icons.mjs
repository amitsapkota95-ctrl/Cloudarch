#!/usr/bin/env node
/**
 * Downloads official Azure architecture SVGs from jajera/azure-icons
 * into public/azure-icons/ and generates public/azure-icons/manifest.json.
 *
 * Usage: node scripts/fetch-azure-icons.mjs
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'azure-icons');
const CATALOG_PATH = path.join(ROOT_DIR, 'src', 'shared', 'azureServiceCatalog.json');
const REPO_URL = 'https://github.com/jajera/azure-icons.git';
const TARBALL_URL = 'https://codeload.github.com/jajera/azure-icons/tar.gz/refs/heads/main';

const CATEGORY_LABELS = {
  'ai-machine-learning': 'AI + Machine Learning',
  analytics: 'Analytics',
  'app-services': 'App Services',
  'azure-ecosystem': 'Azure Ecosystem',
  'azure-stack': 'Azure Stack',
  blockchain: 'Blockchain',
  compute: 'Compute',
  containers: 'Containers',
  databases: 'Databases',
  devops: 'DevOps',
  general: 'General',
  'hybrid-multicloud': 'Hybrid + Multicloud',
  identity: 'Identity',
  integration: 'Integration',
  intune: 'Intune',
  iot: 'IoT',
  'management-governance': 'Management + Governance',
  menu: 'Menu',
  migrate: 'Migrate',
  'mixed-reality': 'Mixed Reality',
  mobile: 'Mobile',
  monitor: 'Monitor',
  networking: 'Networking',
  'new-icons': 'New Icons',
  other: 'Other',
  security: 'Security',
  storage: 'Storage',
  web: 'Web',
};

const GENERIC_AZURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" fill="none">
  <defs>
    <linearGradient id="azGenericGrad" x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3CCBF4"/>
      <stop offset="55%" stop-color="#0078D4"/>
      <stop offset="100%" stop-color="#005BA1"/>
    </linearGradient>
  </defs>
  <rect x="4" y="4" width="40" height="40" rx="10" fill="url(#azGenericGrad)" fill-opacity="0.12" stroke="#0078D4" stroke-width="1.5"/>
  <path d="M19.5 33H33.5C36.5376 33 39 30.5376 39 27.5C39 24.6641 36.854 22.3304 34.0953 22.0322C33.3635 17.4827 29.4239 14 24.6667 14C19.6537 14 15.5419 17.8617 15.1489 22.7755C12.2392 23.3831 10 25.9631 10 29.05C10 31.2315 11.7685 33 13.95 33H19.5Z" fill="url(#azGenericGrad)"/>
  <circle cx="24" cy="25" r="2.25" fill="#FFFFFF"/>
</svg>
`;

function formatCategoryLabel(rawCategory) {
  if (!rawCategory) return 'General';
  if (CATEGORY_LABELS[rawCategory]) return CATEGORY_LABELS[rawCategory];
  return rawCategory
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function titleCaseFromSlug(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map((word) => {
      const upper = ['ai', 'api', 'cdn', 'ddos', 'dns', 'hpc', 'iot', 'ip', 'ml', 'nat', 'nsg', 'sap', 'sql', 'ssh', 'vm', 'vpn', 'waf', 'wan'];
      if (upper.includes(word.toLowerCase())) return word.toUpperCase();
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

function deriveAliases(slug, name, category, catalogEntry) {
  const aliasSet = new Set();
  const slugWords = slug.split('-').filter((w) => w.length > 1);
  for (const w of slugWords) aliasSet.add(w.toLowerCase());
  if (category) aliasSet.add(category.toLowerCase());
  if (catalogEntry?.aliases) {
    for (const a of catalogEntry.aliases) aliasSet.add(a.toLowerCase());
  }
  if (catalogEntry?.serviceType) {
    const typeTail = catalogEntry.serviceType.split('/').pop();
    if (typeTail) aliasSet.add(typeTail.toLowerCase());
  }
  // Remove exact lowercase name to keep manifest compact
  aliasSet.delete(name.toLowerCase());
  return Array.from(aliasSet).slice(0, 8);
}

async function fetchRepoToTempDir(tempDir) {
  const repoDir = path.join(tempDir, 'azure-icons');
  try {
    console.log('Cloning jajera/azure-icons (shallow)...');
    execFileSync('git', ['clone', '--depth', '1', REPO_URL, repoDir], {
      stdio: 'pipe',
    });
    return repoDir;
  } catch (gitErr) {
    console.warn('git clone failed, falling back to tarball download:', gitErr.message);
    const response = await fetch(TARBALL_URL);
    if (!response.ok) {
      throw new Error(`Failed to fetch tarball (${response.status} ${response.statusText})`);
    }
    const tarPath = path.join(tempDir, 'azure-icons.tar.gz');
    const buffer = Buffer.from(await response.arrayBuffer());
    fs.writeFileSync(tarPath, buffer);
    fs.mkdirSync(repoDir, { recursive: true });
    execFileSync('tar', ['-xzf', tarPath, '-C', repoDir, '--strip-components=1'], {
      stdio: 'pipe',
    });
    return repoDir;
  }
}

function walkSvgFiles(dir, baseDir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSvgFiles(fullPath, baseDir));
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.svg')) {
      results.push(path.relative(baseDir, fullPath));
    }
  }
  return results;
}

async function main() {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const bySlug = catalog.bySlug || {};

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'azure-icons-'));
  try {
    const repoDir = await fetchRepoToTempDir(tempDir);
    const iconsSourceDir = path.join(repoDir, 'icons');
    const iconsJsonPath = path.join(repoDir, 'icons.json');

    let repoMetaByPath = new Map();
    if (fs.existsSync(iconsJsonPath)) {
      const rawIconsJson = JSON.parse(fs.readFileSync(iconsJsonPath, 'utf8'));
      for (const item of rawIconsJson) {
        if (item.path) {
          repoMetaByPath.set(item.path.replace(/^icons\//, ''), item);
        }
      }
    }

    // Prepare clean output directory
    fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });

    // Write fallback generic icon
    fs.writeFileSync(path.join(OUTPUT_DIR, 'generic-azure.svg'), GENERIC_AZURE_SVG, 'utf8');

    const svgRelativePaths = walkSvgFiles(iconsSourceDir, iconsSourceDir).sort();
    const manifest = [];
    const seenIds = new Set();

    // Always include fallback icon first/accessible
    manifest.push({
      id: 'generic-azure',
      name: 'Azure Resource (Generic)',
      aliases: ['azure', 'resource', 'cloud', 'generic', 'unknown'],
      category: 'General',
      serviceType: 'microsoft.resources/generic',
      path: '/azure-icons/generic-azure.svg',
    });
    seenIds.add('generic-azure');

    for (const relPath of svgRelativePaths) {
      const normalizedRel = relPath.split(path.sep).join('/');
      const parts = normalizedRel.split('/');
      const rawCategory = parts.length > 1 ? parts[0] : 'general';
      const fileName = parts[parts.length - 1];
      const baseSlug = fileName.replace(/\.svg$/i, '').toLowerCase();

      const destPath = path.join(OUTPUT_DIR, normalizedRel);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(path.join(iconsSourceDir, relPath), destPath);

      const meta = repoMetaByPath.get(normalizedRel);
      const id = seenIds.has(baseSlug) ? `${rawCategory}-${baseSlug}` : baseSlug;
      seenIds.add(id);

      const name = meta?.fullname || titleCaseFromSlug(baseSlug);
      const category = formatCategoryLabel(meta?.category || rawCategory);
      const catalogEntry = bySlug[baseSlug] || bySlug[id] || null;
      const serviceType = catalogEntry?.serviceType || null;
      const aliases = deriveAliases(baseSlug, name, rawCategory, catalogEntry);

      manifest.push({
        id,
        name,
        aliases,
        category,
        serviceType,
        path: `/azure-icons/${normalizedRel}`,
      });
    }

    // Sort: prioritized services with known serviceType first within alphabetical order, or clean alphabetical by category + name
    manifest.sort((a, b) => {
      if (a.id === 'generic-azure') return 1;
      if (b.id === 'generic-azure') return -1;
      if (a.category !== b.category) return a.category.localeCompare(b.category);
      return a.name.localeCompare(b.name);
    });

    const manifestPath = path.join(OUTPUT_DIR, 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    console.log(
      `Done! Installed ${manifest.length} Azure icons (including generic fallback) into ${path.relative(ROOT_DIR, OUTPUT_DIR)}`
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Failed to fetch Azure icons:', err);
  process.exit(1);
});
