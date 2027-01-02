/** The empty parts of the window. This file uses no other part, so that every part can use it while it loads. */
import { h } from '../ui/dom';

export const saved = h('span', { class: 'saved', role: 'status' });
export const words = h('span');
export const updInfo = h('button', { class: 'build', type: 'button', hidden: true });
export const zoomLab = h('span', { class: 'zl' });
export const page = h('div', { class: 'page' });
/** Below the pages of a chapter of a book: the way to the ones before and after it. */
export const nextBar = h('nav', { class: 'nextbar', 'aria-label': 'Chapters', hidden: true });
export const canvas = h('main', { class: 'canvas' }, page, nextBar);
export const outline = h('nav', { class: 'outline', 'aria-label': 'Navigation' });
export const pdfHost = h('div', { class: 'pdfhost' });
export const splitter = h('div', { class: 'splitter', role: 'separator', 'aria-orientation': 'vertical' });
export const findBar = h('div', { class: 'findbar', hidden: true });
