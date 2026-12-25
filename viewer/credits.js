// credits.js: whose work is in the page. Only what is served, or built into what is served.
// Taken from the SOURCE.txt files under blender/assets and incoming. An entry that drops out is deleted here.

import { russian, say, t } from './lang.js';
import { $, el } from './panels.js';

const CC0 = ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'];
const CREDITS = [
  { id: 'page', what: 'This page', by: 'An unofficial fan work, made for a home tabletop campaign',
    note: 'Not affiliated with or endorsed by the owners or licensees of Dune. Names from that setting belong to their owners. House Ranveig, its estate and its crest are the campaign\'s own.' },
  { id: 'surfaces', what: 'Stone, wood and metal surfaces', by: 'Texture Pack by Lynocs', url: 'https://lynocs.itch.io/texture-pack', licence: CC0,
    note: 'Turned into greyscale detail. The author calls the textures AI-assisted. Cloth strokes and worn armour paint are our own.' },
  { id: 'bodies', what: 'Bodies and hair of the figures', by: 'Universal Base Characters by Quaternius', url: 'https://quaternius.itch.io/universal-base-characters', licence: CC0 },
  { id: 'armour', what: 'Shapes of the armour', by: 'Stuffin3D', url: 'https://stuffin3d.com', licence: CC0,
    note: 'Rebuilt from measurements of four models. The author states they were made with AI tools and retouched by hand.' },
  { id: 'posesHand', what: 'Poses, animated by hand', by: 'Universal Animation Library 1 and 2 by Quaternius', url: 'https://quaternius.itch.io/universal-animation-library', licence: CC0 },
  { id: 'posesReal', what: 'Poses, recorded from people', by: 'Carnegie Mellon University motion capture database', url: 'http://mocap.cs.cmu.edu', licence: ['free for research and commercial use'],
    note: 'The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.' },
  { id: 'drawing', what: 'Drawing in the browser', by: 'three.js', url: 'https://threejs.org', licence: ['MIT', 'https://github.com/mrdoob/three.js/blob/r160/LICENSE'] },
  { id: 'lettering', what: 'Lettering', by: 'Marcellus, Alegreya Sans and Forum, from Google Fonts', url: 'https://fonts.google.com', licence: ['SIL Open Font License 1.1', 'https://openfontlicense.org'] },
];

const link = (text, href) => (href ? el('a', { href, target: '_blank', rel: 'noopener noreferrer', textContent: text }) : text);

export function buildCredits() {
  $('credits-list').replaceChildren(...CREDITS.map(c => {
    const own = russian() && say('credits', c, 'before');           // stands before a sentence that must stay as its author wrote it
    const [name, href] = c.licence ?? [], licence = say('credits', { id: c.id, licence: name }, 'licence');
    return el('li', {},
      el('h3', { textContent: say('credits', c, 'what') }), el('p', {}, link(say('credits', c, 'by'), c.url)), ...(c.licence ? [el('p', { className: 'licence' }, t('licence'), link(licence, href))] : []),
      ...(own ? [el('p', { className: 'note', textContent: own })] : []),
      ...(c.note ? [el('p', { className: 'note', textContent: say('credits', c, 'note'), lang: own ? 'en' : '' })] : []));
  }));
}
