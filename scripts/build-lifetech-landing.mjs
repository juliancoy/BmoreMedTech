import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import brand from '../../OrgPortal/shared/lifetechBrand.json' with { type: 'json' };
import appearance from '../lib/lifetech-branding.json' with { type: 'json' };

const root = new URL('../', import.meta.url);
const output = new URL('dist-lifetech/', root);
const images = new URL('assets/images/', output);
await rm(output, { recursive: true, force: true });
await cp(new URL('landing/', root), output, { recursive: true });
const navigation = await readFile(new URL('lib/lifetech-sidebar.html', root), 'utf8');
const { imagery } = appearance.brandThemes.themes.find(theme => theme.id === 'ankhtech');
const brandAssets = [
  ['LifeTech wordmark', '/assets/images/lifetech-namebanner.webp'],
  ['Ankh and snakes icon', imagery.icon],
  ['Organization avatar', imagery.avatar],
  ['Brand background', imagery.background],
];
const coreColors = new Set(['teal', 'offWhite', 'gold']);
const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const swatches = colors => colors.map(({ label, value, description }) => `
          <li class="brand-swatch">
            <span class="swatch-color" style="background-color: ${escape(value)}" aria-hidden="true"></span>
            <div><strong>${escape(label)}</strong> <code>${escape(value)}</code>
              <p>${escape(description)}</p>
            </div>
          </li>`).join('');

for (const [file, path] of [['index.html', '/'], ['about.html', '/about'], ['calendar.html', '/calendar'], ['branding.html', '/branding']]) {
  const page = new URL(file, output);
  const html = await readFile(page, 'utf8');
  const sidebar = navigation.replace(`<a href="${path}">`, `<a href="${path}" aria-current="page">`);
  let rendered = html.replace('  <!-- lifetech-navigation -->\n', sidebar);
  if (path === '/branding') {
    rendered = rendered
      .replace('          <!-- lifetech-brand-assets -->', brandAssets.map(([label, url]) => `
          <a class="brand-asset" href="${escape(url)}">
            <img src="${escape(url)}" alt="" loading="lazy">
            <span>${escape(label)}</span>
          </a>`).join(''))
      .replace('          <!-- lifetech-core-colors -->', swatches(brand.colors.filter(color => coreColors.has(color.id))))
      .replace('          <!-- lifetech-supporting-colors -->', swatches(brand.colors.filter(color => !coreColors.has(color.id))));
  }
  await writeFile(page, rendered);
}
await mkdir(images, { recursive: true });
for (const name of ['lifetech-logo.png', 'lifetech-logo-v2.png', 'lifetech-hero.png', 'lifetech-namebanner.webp', 'medtech-community-poster.jpg', 'lifetech-origin-poster.jpg', 'cornelius.png', 'lifetech-about-social.jpg', 'lifetech-branding-social.jpg', 'lifetech-calendar-social.jpg']) {
  await cp(new URL(`assets/images/${name}`, root), new URL(name, images));
}
