import {studio} from './studio-runtime.mjs';
// Shared by the SVG view navigator and the WebGL transform controls.
export const axisColors = Object.freeze({X:'#ee667c',Y:'#94c85b',Z:'#65aaff'});
export const selectionColors = Object.freeze({get active(){return studio.outline;},selected:'#c26424'});
