// Small, original device illustrations. No remote images or product-photo dependency.
function deviceKind(type = '') {
  const model = String(type).toLowerCase();
  if (/^t[3-7]$/.test(model)) return 'litter';
  if (/^d[34]|^feeder/.test(model)) return 'feeder';
  if (/^w|^ctw/.test(model)) return 'fountain';
  return 'purifier';
}
function deviceArt(type) {
  const kind = deviceKind(type);
  const body = {
    litter: `<rect x="48" y="32" width="188" height="166" rx="54" fill="#fafbfc" stroke="#d7dee5" stroke-width="2"/>
      <path d="M61 94Q61 44 108 44h67q46 0 46 50" fill="none" stroke="#fff" stroke-width="9"/>
      <rect x="88" y="72" width="110" height="114" rx="39" fill="#dce4e9"/>
      <rect x="96" y="79" width="94" height="100" rx="34" fill="#b7c5cf"/>
      <path d="M108 153q35-23 71 0v15q-35 15-71 0z" fill="#d7d0c4"/>
      <rect x="52" y="186" width="180" height="24" rx="9" fill="#e6ebef"/>
      <path d="M68 208v8m145-8v8" stroke="#aebcc6" stroke-width="7" stroke-linecap="round"/>
      <circle cx="214" cy="103" r="4" fill="#86b9ae"/><rect x="112" y="48" width="58" height="5" rx="2.5" fill="#c9d4db"/>`,
    feeder: `<rect x="91" y="26" width="112" height="143" rx="27" fill="#edf1f4" stroke="#cfd9e0" stroke-width="2"/>
      <rect x="92" y="25" width="110" height="21" rx="10" fill="#fff" stroke="#d7dee5"/>
      <rect x="100" y="49" width="94" height="65" rx="17" fill="#f9fbfc"/>
      <rect x="125" y="122" width="45" height="29" rx="8" fill="#b8c5ce"/>
      <rect x="135" y="127" width="25" height="4" rx="2" fill="#dce9e8"/>
      <path d="M101 165h92l24 40q-69 25-138 0z" fill="#e0e7eb" stroke="#c8d3db"/>
      <ellipse cx="148" cy="196" rx="55" ry="17" fill="#f7f9fa" stroke="#bfcdd5"/>
      <ellipse cx="148" cy="196" rx="41" ry="10" fill="#d9c6a9"/>
      <path d="M127 193h5m8 6h6m12-8h5m8 7h3" stroke="#af8c61" stroke-width="4" stroke-linecap="round"/>`,
    fountain: `<rect x="65" y="89" width="168" height="116" rx="35" fill="#f8fafb" stroke="#d2dce3" stroke-width="2"/>
      <ellipse cx="149" cy="96" rx="84" ry="30" fill="#e2eaf0" stroke="#c6d5de"/>
      <ellipse cx="149" cy="94" rx="67" ry="21" fill="#bcdae1"/>
      <path d="M149 88V57q0-12 12-12h11" fill="none" stroke="#f9fbfc" stroke-width="15" stroke-linecap="round"/>
      <path d="M174 51v24" stroke="#88c0d0" stroke-width="4" stroke-linecap="round"/>
      <rect x="135" y="144" width="29" height="37" rx="9" fill="#d8eaf0"/><circle cx="149" cy="160" r="3" fill="#70b1ba"/>`,
    purifier: `<rect x="96" y="30" width="106" height="181" rx="32" fill="#f7fafb" stroke="#d3dde3" stroke-width="2"/>
      <rect x="108" y="48" width="82" height="48" rx="17" fill="#e4ecef"/>
      <path d="M118 127h62m-62 12h62m-62 12h62m-62 12h62" stroke="#d0dce2" stroke-width="4" stroke-linecap="round"/>
      <circle cx="149" cy="75" r="6" fill="#9cbbb0"/>`,
  }[kind];
  return `<svg class="device-art" viewBox="0 0 300 240" aria-hidden="true"><ellipse cx="150" cy="219" rx="100" ry="10" fill="#496575" opacity=".08"/>${body}</svg>`;
}
export { deviceArt, deviceKind };
