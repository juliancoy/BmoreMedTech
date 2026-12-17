import { cp, mkdir, rm } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const output = new URL('dist-lifetech/', root);
const images = new URL('assets/images/', output);
await rm(output, { recursive: true, force: true });
await cp(new URL('landing/', root), output, { recursive: true });
await mkdir(images, { recursive: true });
for (const name of ['lifetech-logo.png', 'lifetech-logo-v2.png', 'lifetech-hero.png', 'lifetech-namebanner.webp', 'medtech-community-poster.jpg']) {
  await cp(new URL(`assets/images/${name}`, root), new URL(name, images));
}
