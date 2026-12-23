#!/usr/bin/env node
/* TickerMakerJS (kerker.js)
   list.json (soft+node 統合) + type.json (mod×type のテンプレート) から CSS を生成する。
   出荷 type.json のマスは各 mod の type0/1/5/6 の12マス (type2・3・4 は欠番。2026-11-25 に type2/3 を廃止し type5/6 を新設)。
   引数なしでは type.json に存在するマスだけを生成する。存在しないマスを明示指定するとエラーで終わる。
   使い方:
     node kerker.js [dir]                  -> dir/list.json + dir/type.json から、type.json にある全マスを生成し dir/<mod>/<type>.css に書く
     node kerker.js [dir] 330              -> mod330 の (type.json にある) type だけ
     node kerker.js [dir] 402 1            -> mod402 type1 だけ (dir を省略し node kerker.js 402 1 でも可)

   データモデルの約束 (凍結 CSS の実測に基づく):
   - type0 は色・幅ともソフトウェア既定値のみ。サーバー個別値は使わない。
   - type0 以外 (出荷分では type1/5/6) は node.ovr (bcolor/scolor/tcolor/width/bicon) があればそちらを優先し、無ければ既定値。
     ただし type6 のテンプレートは {tcolor} を参照しないため、type6 では tcolor の上書きは効かない (文字は #fff 固定)。
   - pad は幅 + 3 で常に導出する。lead セグメント幅 (lead_segment_pattern を持つテンプレート用) は pad - 2。
   - bicon: ovr.bicon が 'transparent' なら lead セグメント自体を出さない。
     色があればその色、無ければ type 既定 (type2=#fff / type3=#000)。lead は type2/3 廃止により出荷テンプレートでは未使用 (自作テンプレート用に機構は残す)。
   - 照合キー: mod330 は fqdn、mod402/430 は sname があれば sname、無ければ fqdn。
   - 表示テキスト (node.text) は texto()+escss_encode 済みの文字列をそのまま使う。
   - アイコンはソフトウェアロゴのみ (sicon・個別アイコン画像は凍結 CSS に未反映だったため)。
     ただし node.icon_data (data URI) がある場合だけ、そのサーバー専用変数を割り当てる (旧来の特別枠、上限10件)。
*/
const fs = require("fs");
const path = require("path");

const MODS = ["330", "402", "430"];
const TYPES = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]; // 番号の形式チェック用。実在は type.json 側で判定する

// ---- 引数 ----
let args = process.argv.slice(2);
let dir = __dirname, modArg = null, typeArg = null;
if (args.length && MODS.includes(args[0])) {
  modArg = args[0]; typeArg = args[1] || null;
} else {
  if (args.length) dir = args[0];
  modArg = args[1] || null; typeArg = args[2] || null;
}
if (modArg !== null && !MODS.includes(modArg)) { console.error(`mod は ${MODS.join("/")} のいずれかです: ${modArg}`); process.exit(1); }
if (typeArg !== null && !TYPES.includes(typeArg)) { console.error(`type は ${TYPES.join("/")} のいずれかです: ${typeArg}`); process.exit(1); }
const targetMods = modArg ? [modArg] : MODS;
const targetTypes = typeArg ? [typeArg] : TYPES;

// ---- データ ----
const list = JSON.parse(fs.readFileSync(path.join(dir, "list.json"), "utf8"));
const types = JSON.parse(fs.readFileSync(path.join(dir, "type.json"), "utf8"));
const soft = list.filter(e => e.kind === "soft").map(e => ({ id: e.var, name: e.name, data: e.data, width: e.width, bcolor: e.bcolor, scolor: e.scolor, tcolor: e.tcolor }));
const softByVar = Object.fromEntries(soft.map(sw => [sw.id, sw]));
const node = list.filter(e => e.kind === "node");

// ---- 個別アイコン (icon_data) の専用変数割り当て ----
const XCHAR = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
function encode62(v){
  let r = "";
  while (v > 0){ r = XCHAR[v % 62] + r; v = Math.floor(v / 62); }
  return r || "0";
}
const INDIVIDUAL_LIMIT = 10;
const commonVarNames = new Set();
for (const cell of Object.values(types)) for (const v of cell.common_vars) commonVarNames.add(v.name);
const individual = node.filter(s => s.icon_data);
if (individual.length > INDIVIDUAL_LIMIT) {
  console.error(`個別アイコンは上限 ${INDIVIDUAL_LIMIT} 件です (現在 ${individual.length} 件)`);
  process.exit(1);
}
for (const s of individual) {
  if (!s.id) { console.error(`個別アイコンには id が必要です: ${s.fqdn}`); process.exit(1); }
  s._iconVar = encode62(s.id);
  if (commonVarNames.has(s._iconVar)) {
    console.error(`個別アイコン対象外: ${s.fqdn} (id ${s.id} → --${s._iconVar} が共通変数と衝突します)`);
    process.exit(1);
  }
}

// ---- 生成 ----
function fill(template, vals) {
  let out = template;
  for (const k of ["lead_segment", "fqdn", "pad", "icon", "bcolor", "scolor", "tcolor", "text"]) {
    out = out.split("{" + k + "}").join(String(vals[k] ?? ""));
  }
  return out;
}

// ブランド用プレースホルダの置換表。type.json の prefix / tail に書かれた
// {tit} {titj} {titurl} {license} {version} を生成時に実値へ置き換える。
// プレースホルダの無いテンプレート (凍結再現用アーカイブ) は素通し。
const BRAND = {
  "{tit}": "#TickerMaker",
  "{titj}": "ティッカー・メイカー",
  "{titurl}": "https://github.com/InstanceTicker/TickerMaker",
  "{license}": "(C)2018-2026 #TickerMaker and #InstanceTicker by weepjp Released under the MIT license. ( Based on custom.css of (C)2018 kyori19 and (C)2019 yi0713 )"
};
function version62(){
  const d = new Date();
  const p = n => String(n).padStart(2, "0");
  let n = BigInt("" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()));
  const A = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let s = "";
  while (n > 0n) { s = A[Number(n % 62n)] + s; n = n / 62n; }
  return s || "0";
}
function fillBrand(s){
  let o = s;
  for (const k in BRAND) o = o.split(k).join(BRAND[k]);
  if (o.includes("{version}")) o = o.split("{version}").join(version62());
  return o;
}
function generate(mod, type) {
  const tpl = types[`${mod}-${type}`];
  if (!tpl) { console.error(`エラー: type.json に ${mod}-${type} のテンプレートがありません (出荷 type.json は type0/1/5/6 のみ。type2・3・4 は欠番です)`); process.exit(1); }
  const useOvr = type !== "0";

  let out = fillBrand(tpl.prefix);

  // :root — 共通変数 + アイコン変数 (list.json の soft の並び)
  const decls = [];
  for (const v of tpl.common_vars) decls.push(`--${v.name}:${v.value};`);
  for (const sw of soft) {
    decls.push(`--${sw.id}:` + tpl.icon_value_pattern.split("{data}").join(sw.data) + ";");
  }
  for (const s of individual) {
    decls.push(`--${s._iconVar}:` + tpl.icon_value_pattern.split("{data}").join(s.icon_data) + ";");
  }
  out += ":root{" + decls.join("") + "}";

  // 固定ルール2件
  out += tpl.after_root_separator + tpl.special_rules[0] + "}";
  out += tpl.rule_separator + tpl.special_rules[1] + "}";

  const padExc = tpl.ruleB_pad_exceptions || {};
  for (const srv of node) {
    const d = softByVar[srv.icon] || {};
    const ovr = useOvr ? (srv.ovr || {}) : {};
    const width = ovr.width !== undefined ? ovr.width : d.width;
    const pad = width + 3;
    const vals = {
      fqdn: mod === "330" ? srv.fqdn : (srv.sname || srv.fqdn),
      pad,
      icon: srv._iconVar || srv.icon,
      bcolor: ovr.bcolor !== undefined ? ovr.bcolor : d.bcolor,
      scolor: ovr.scolor !== undefined ? ovr.scolor : d.scolor,
      tcolor: ovr.tcolor !== undefined ? ovr.tcolor : d.tcolor,
      text: srv.text,
      lead_segment: "",
    };
    if (tpl.lead_segment_pattern) {
      const bicon = ovr.bicon;
      if (bicon !== "transparent") {
        const color = bicon !== undefined ? bicon : (type === "2" ? "#fff" : "#000");
        vals.lead_segment = tpl.lead_segment_pattern
          .split("{bicon}").join(color)
          .split("{leadw}").join(String(pad - 2))
          .split("{bcolor}").join(vals.bcolor);
      }
    }
    out += tpl.rule_separator + fill(tpl.ruleA.selector, vals) + "{" + fill(tpl.ruleA.body, vals) + "}";
    if (tpl.ruleB) {
      // ruleB の pad 例外 (type.json 側の例外表)。lead 幅は A の pad-2 のまま (凍結 CSS の実測)
      const valsB = padExc[vals.fqdn] !== undefined ? { ...vals, pad: padExc[vals.fqdn] } : vals;
      out += tpl.rule_separator + fill(tpl.ruleB.selector, valsB) + "{" + fill(tpl.ruleB.body, valsB) + "}";
    }
  }

  // tail の {size} / {list} は生成時の実数で置換する。プレースホルダの無い tail
  // (凍結再現用アーカイブなど) はそのまま出す。サイズは tail 自身を含めた総バイト数
  // を 1048576 で割って小数2桁 (凍結時の表記に合わせた計算)。
  const tailTpl = fillBrand(tpl.tail).split("{list}").join(String(node.length));
  let tail = tailTpl;
  if (tailTpl.includes("{size}")) {
    let sizeStr = "0.00";
    for (let i = 0; i < 5; i++) {
      tail = tailTpl.split("{size}").join(sizeStr);
      const next = (Buffer.byteLength(out + tail, "utf8") / 1048576).toFixed(2);
      if (next === sizeStr) break;
      sizeStr = next;
      tail = tailTpl.split("{size}").join(sizeStr);
    }
  }
  out += tail;
  return out;
}

// 生成対象: type を明示した場合はそのマスだけ (無ければ generate がエラーで落とす)。
// 省略時は type.json に存在するマスだけを対象にする。
const jobs = [];
for (const mod of targetMods) {
  const ts = typeArg ? [typeArg] : targetTypes.filter(t => types[`${mod}-${t}`]);
  for (const t of ts) jobs.push([mod, t]);
}
if (!jobs.length) { console.error("type.json に生成できるマスがありません"); process.exit(1); }
for (const [mod, type] of jobs) {
  const out = generate(mod, type);
  const outDir = path.join(dir, mod);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, `${type}.css`), out);
  console.log(`wrote ${mod}/${type}.css`, out.length, "chars,", node.length, "servers");
}
