import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist-lifetech/', root);
const images = new URL('assets/images/', output);
await rm(output, { recursive: true, force: true });
await cp(new URL('landing/', root), output, { recursive: true });
const navigation = await readFile(new URL('lib/lifetech-sidebar.html', root), 'utf8');
for (const [file, path] of [['index.html', '/'], ['about.html', '/about']]) {
  const page = new URL(file, output);
  const html = await readFile(page, 'utf8');
  const sidebar = navigation.replace(`<a href="${path}">`, `<a href="${path}" aria-current="page">`);
  await writeFile(page, html.replace('  <!-- lifetech-navigation -->\n', sidebar));
}
await mkdir(images, { recursive: true });
for (const name of ['lifetech-logo.png', 'lifetech-logo-v2.png', 'lifetech-hero.png', 'lifetech-namebanner.webp', 'medtech-community-poster.jpg', 'lifetech-origin-poster.jpg']) {
  await cp(new URL(`assets/images/${name}`, root), new URL(name, images));
}
