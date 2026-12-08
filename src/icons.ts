const icons:Record<string,string>={
 flag:'<path d="M5 19V3l14 4.5L5 12"/><path d="M2.5 20h5"/>',
 list:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 9h8M8 13h8M8 17h5"/>',
 screen:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="M4 8l2-3 3 .3 1-2h4l1 2 3-.3 2 3-1 3 1 3-2 3-3-.3-1 2h-4l-1-2-3 .3-2-3 1-3z"/>',
 right:'<path d="m9 6 6 6-6 6"/>',back:'<path d="m15 6-6 6 6 6"/>',
 play:'<path d="M8 4v16l12-8z"/>',pause:'<path d="M8 5v14M16 5v14"/>',
 grid:'<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/>',
 cube:'<path d="M12 3 3 8v8l9 5 9-5V8zM3 8l9 5 9-5m-9 5v8"/>',
 image:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m3 16 6-5 4 4 3-3 5 5"/><circle cx="16" cy="9" r="1"/>',
 check:'<path d="m5 12 4 4L19 6"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',
 reset:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/>', book:'<path d="M4 19V5h7l1 2 1-2h7v14h-7l-1 2-1-2zM12 7v14"/>',
 map:'<path d="M9 4 3 7v13l6-3 6 3 6-3V4l-6 3zm0 0v13m6-10v13"/>',
 trail:'<path d="M4 18c3-9 8-13 16-12" stroke-dasharray="3 3"/><circle cx="20" cy="6" r="2"/><circle cx="4" cy="18" r="1.5"/>',
 first:'<path d="M6 5v14M18 6l-8 6 8 6z"/>',last:'<path d="M18 5v14M6 6l8 6-8 6z"/>',
 help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2m0 2h.01"/>'
};
export function icon(name:string){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]??icons.flag}</svg>`}
