import {readFile} from 'node:fs/promises';
import {geometry,pathsAt,colors} from './startup.mjs';
const png=await readFile(new URL('../../icons/icon-512.png',import.meta.url));
const g=geometry(png);
console.log(JSON.stringify({colors,paths:[g.fixed,pathsAt(0,g.bands)]}));
