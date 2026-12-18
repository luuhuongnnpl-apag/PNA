/* Import danh sách cấp tài khoản — đọc tệp tại máy, không gửi tệp ra ngoài. */
const clean = v => String(v ?? "").replace(/\u00a0/g, " ").trim();
export const dateISO = value => {
  const s = clean(value); if (!s) return "";
  let m = /^(\d{1,2})[/. -](\d{1,2})[/. -](\d{4})$/.exec(s);
  let y, mo, d;
  if (m) [d, mo, y] = m.slice(1).map(Number);
  else if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) [y, mo, d] = m.slice(1).map(Number);
  else return "";
  if (y < 1900 || y > new Date().getFullYear() || mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d || dt > new Date()) return "";
  return dt.toISOString().slice(0, 10);
};
const key = v => clean(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]/g, "");
const aliases = {
  mssv: ["masv","masinhvien","mssv","msv","mahs","studentid","studentcode","masinhvienmssv","masvmsv","masvmssv","msinhvien"],
  name: ["hovaten","hoten","hovatensinhvien","hotensinhvien","hovatensv","hotensv","hotendemvaten","fullname","tunhientensinhvien"],
  surname: ["hovadem","hodem","hotendem","ho","lastname","surname"],
  given: ["ten","tensinhvien","firstname","givenname"],
  birth: ["ngaysinh","ngaythangnamsinh","ngaysinhddmmyyyy","ngaysinhdmy","ns","dob","birthday","dateofbirth"],
  phone: ["sdt","sodienthoai","dienthoai","dienthoailienhe","sodienthoailienhe","mobile","phone","phonenumber","sdtcanhan"],
  mail: ["email","gmail","emailcanhan","gmailcanhan","emailkhongbatbuoc","gmailkhongbatbuoc","emailgoogle","emaildangnhap","diachiemail","thudientu","emaillienhe","emailhocvien","emailsinhvien","gmailsinhvien","emailgmail","gmailgmail"]
};
const fieldOf = value => { const k = key(value); return Object.keys(aliases).find(f => aliases[f].includes(k)); };
const headerOf = row => {
  const cols = {};
  row.forEach((v, i) => { const f = fieldOf(v); if (f && cols[f] == null) cols[f] = i; });
  return cols.mssv != null && (cols.name != null || cols.given != null) ? cols : null;
};
const serialDate = (value, date1904) => {
  const n = Number(value); if (!/^\d+(\.\d+)?$/.test(clean(value)) || !Number.isFinite(n) || n < 0 || n > 100000 || (!date1904 && Math.floor(n) === 60)) return value;
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, n < 60 ? 31 : 30);
  return new Date(base + Math.floor(n) * 86400000).toISOString().slice(0, 10);
};
export function extractRows(matrix, { fallback = false, excel = false, date1904 = false } = {}) {
  const idx = matrix.findIndex(r => headerOf(r));
  if (idx < 0 && !fallback) return [];
  const cols = idx < 0 ? { mssv: 0, name: 1, birth: 2, phone: 3, mail: 4 } : headerOf(matrix[idx]);
  const out = [];
  for (let i = idx + 1; i < matrix.length; i++) {
    const row = matrix[i]; if (!row.some(v => clean(v)) || headerOf(row)) continue;
    const get = f => clean(row[cols[f]]);
    const name = get("name") || [get("surname"), get("given")].filter(Boolean).join(" ");
    let birth = get("birth");
    if (excel && birth && /^\d+(\.\d+)?$/.test(birth)) birth = serialDate(birth, date1904);
    if (![get("mssv"), name, birth, get("phone"), get("mail")].some(Boolean)) continue;
    out.push({ mssv: get("mssv"), name, birth: dateISO(birth) || birth, phone: get("phone"), mail: get("mail"), source: i + 1 });
  }
  return out;
}
export function delimited(text, fallback = false) {
  text = String(text || "").replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/).filter(s => s.trim()).slice(0, 10).join("\n");
  const sep = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  const rows = []; let row = [], cell = "", quoted = false;
  for (let i=0; i<text.length; i++) {
    const c = text[i];
    if (c === '"') { if (quoted && text[i+1] === '"') { cell += '"'; i++; } else if (quoted || !cell) quoted = !quoted; else cell += c; }
    else if (!quoted && c === sep) { row.push(cell); cell=""; }
    else if (!quoted && (c === "\n" || c === "\r")) { if(c === "\r" && text[i+1] === "\n") i++; row.push(cell); rows.push(row); row=[]; cell=""; }
    else cell += c;
  }
  if (quoted) throw new Error("Danh sách có dấu ngoặc kép chưa đóng.");
  row.push(cell); rows.push(row);
  return extractRows(rows, { fallback });
}
const xml = text => {
  const d = new DOMParser().parseFromString(text, "application/xml");
  if (d.getElementsByTagName("parsererror").length) throw new Error("Tệp có cấu trúc XML không hợp lệ.");
  return d;
};
const all = (node, name) => Array.from(node.getElementsByTagNameNS("*", name));
const attr = (node, name) => Array.from(node.attributes || []).find(a => a.localName === name)?.value || "";
/* XLSX/DOCX là ZIP. Chỉ đọc các phần XML cần thiết, giới hạn kích thước để bảo vệ trình duyệt. */
async function packageReader(file) {
  if (file.size > 20 * 1024 * 1024) throw new Error("Tệp vượt quá 20 MB. Hãy chia danh sách thành các tệp nhỏ hơn.");
  const data = await file.arrayBuffer(), view = new DataView(data), u = new Uint8Array(data), decoder = new TextDecoder();
  let end = -1;
  for (let i = data.byteLength - 22; i >= Math.max(0, data.byteLength - 65557); i--) if(view.getUint32(i,true) === 0x06054b50 && i+22+view.getUint16(i+20,true)===data.byteLength) { end=i; break; }
  if (end < 0) throw new Error("Không đọc được tệp Office. Hãy lưu lại dưới định dạng .xlsx hoặc .docx.");
  const n = view.getUint16(end+10,true), entries=new Map();
  let p=view.getUint32(end+16,true);
  for(let i=0;i<n;i++) {
    if(p+46>data.byteLength || view.getUint32(p,true)!==0x02014b50) throw new Error("Tệp nén không hợp lệ.");
    const flags=view.getUint16(p+8,true), method=view.getUint16(p+10,true), compressed=view.getUint32(p+20,true), size=view.getUint32(p+24,true);
    const nameLen=view.getUint16(p+28,true), extra=view.getUint16(p+30,true), comment=view.getUint16(p+32,true), offset=view.getUint32(p+42,true);
    const name=decoder.decode(u.subarray(p+46,p+46+nameLen)); entries.set(name,{flags,method,compressed,size,offset});
    p+=46+nameLen+extra+comment;
  }
  let total=0;
  return async (name, optional=false) => {
    const e=entries.get(name); if(!e) { if(optional) return ""; throw new Error("Tệp thiếu thành phần " + name); }
    if(e.flags & 1 || e.size>30*1024*1024 || (total+=e.size)>60*1024*1024) throw new Error("Tệp được mã hóa hoặc quá lớn.");
    const p=e.offset; if(p+30>u.length || view.getUint32(p,true)!==0x04034b50) throw new Error("Tệp nén không hợp lệ.");
    const start=p+30+view.getUint16(p+26,true)+view.getUint16(p+28,true);
    if(start+e.compressed>u.length) throw new Error("Tệp nén bị hỏng.");
    let bytes=u.subarray(start,start+e.compressed);
    if(e.method===8) {
      const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks=[]; let length=0;
      while(true){const {value,done}=await reader.read(); if(done) break; length+=value.length; if(length>e.size || length>30*1024*1024){await reader.cancel(); throw new Error("Dữ liệu giải nén vượt giới hạn.");} chunks.push(value);}
      bytes=new Uint8Array(length); let pos=0; for(const chunk of chunks){bytes.set(chunk,pos);pos+=chunk.length;}
    } else if(e.method!==0) throw new Error("Định dạng nén tệp không được hỗ trợ.");
    if(bytes.length!==e.size) throw new Error("Tệp nén bị hỏng.");
    return decoder.decode(bytes);
  };
}
const colIndex = s => { let n=0; for(const c of String(s).match(/^[A-Z]+/)?.[0] || "") n=n*26+c.charCodeAt(0)-64; return n-1; };
const resolvePath = (base, dest) => {
  const parts=(dest.startsWith("/")?dest.slice(1):base+"/"+dest).split("/"), out=[];
  for(const p of parts) { if(p==="..") out.pop(); else if(p && p!==".") out.push(p); }
  return out.join("/");
};
async function xlsx(read) {
  const book=xml(await read("xl/workbook.xml")), rel=xml(await read("xl/_rels/workbook.xml.rels"));
  const links=new Map(all(rel,"Relationship").filter(r=>attr(r,"TargetMode")!=="External").map(r=>[attr(r,"Id"),attr(r,"Target")]));
  const sharedXML=await read("xl/sharedStrings.xml",true), shared=sharedXML?all(xml(sharedXML),"si").map(si=>all(si,"t").map(t=>t.textContent).join("")):[];
  const stylesXML=await read("xl/styles.xml",true), formats={}; let xfs=[];
  if(stylesXML){const d=xml(stylesXML); for(const n of all(d,"numFmt")) formats[attr(n,"numFmtId")]=attr(n,"formatCode"); const cx=all(d,"cellXfs")[0]; if(cx) xfs=all(cx,"xf").map(n=>formats[attr(n,"numFmtId")]||"");}
  const date1904=["1","true"].includes(attr(all(book,"workbookPr")[0]||{},"date1904"));
  const choices=[];
  for(const sheet of all(book,"sheet")) {
    if(attr(sheet,"state")==="hidden" || attr(sheet,"state")==="veryHidden") continue;
    const target=links.get(attr(sheet,"id")); if(!target) continue;
    const d=xml(await read(resolvePath("xl",target))), matrix=[];
    for(const r of all(d,"row")){
      const row=[]; for(const c of all(r,"c")){
        let ix=colIndex(attr(c,"r")); if(ix<0) ix=row.length;
        if(ix>1023) continue;
        const type=attr(c,"t"), v=all(c,"v")[0]?.textContent || "";
        let value=type==="s"?shared[Number(v)]??"":type==="inlineStr"?all(c,"t").map(t=>t.textContent).join(""):v;
        const format=xfs[Number(attr(c,"s"))]||"";
        if((!type||type==="n") && /^0{2,}$/.test(format) && /^\d+$/.test(value)) value=value.padStart(format.length,"0");
        row[ix]=value;
      }
      matrix.push(row);
    }
    const rows=extractRows(matrix,{excel:true,date1904});
    if(rows.length) choices.push({label:attr(sheet,"name")||"Trang tính",rows});
  }
  return choices;
}
async function docx(read) {
  const d=xml(await read("word/document.xml")), choices=[];
  all(d,"tbl").forEach((table,i)=>{
    const matrix=Array.from(table.children).filter(n=>n.localName==="tr").map(r=>Array.from(r.children).filter(n=>n.localName==="tc").flatMap(c=>{
      const text=all(c,"p").map(p=>all(p,"t").map(t=>t.textContent).join("")).join(" ").trim();
      const span=Math.max(1,Math.min(100,Number(attr(all(c,"gridSpan")[0]||{},"val"))||1));
      return [text,...Array(span-1).fill("")];
    }));
    const rows=extractRows(matrix);
    if(rows.length) choices.push({label:"Bảng "+(i+1),rows});
  });
  return choices;
}
export async function importStudentFile(file) {
  const ext=file.name.toLowerCase().split(".").pop();
  if(file.size>20*1024*1024) throw new Error("Tệp vượt quá 20 MB.");
  let choices;
  if(ext==="csv" || ext==="tsv") choices=[{label:"Danh sách",rows:delimited(await file.text())}];
  else if(ext==="xlsx" || ext==="docx") {const read=await packageReader(file); choices=await (ext==="xlsx"?xlsx(read):docx(read));}
  else throw new Error("Chọn tệp Excel .xlsx, Word .docx hoặc CSV. Với .xls/.doc cũ, hãy lưu lại thành .xlsx/.docx.");
  choices=choices.filter(c=>c.rows.length);
  if(!choices.length) throw new Error("Không tìm thấy danh sách. Tệp cần có hàng tiêu đề Mã SV và Họ và tên, cùng các cột Ngày sinh, Điện thoại, Gmail nếu có.");
  return choices;
}
export function validateStudents(rows, existing, toEmail, accountDomain) {
  const seenId=new Map(), seenEmail=new Map();
  const results=rows.map(r=>{
    const mssv=clean(r.mssv), name=clean(r.name).replace(/\s+/g," "), birth=dateISO(r.birth), phone=clean(r.phone).replace(/[\s().-]/g,""), mail=clean(r.mail).toLowerCase(), errors=[];
    if(!/^[a-zA-Z0-9._-]{2,50}$/.test(mssv)) errors.push("Mã SV không hợp lệ");
    if(!name) errors.push("Thiếu họ và tên");
    if(clean(r.birth) && !birth) errors.push("Ngày sinh không hợp lệ");
    if(phone && !/^(?:\+?\d{9,15})$/.test(phone)) errors.push("Số điện thoại không hợp lệ");
    if(phone && /^\d{9}$/.test(phone)) errors.push("Kiểm tra số điện thoại: có thể thiếu số 0 đầu");
    if(mail && (!/^[^\s@/]+@[^\s@/.]+(?:\.[^\s@/.]+)+$/.test(mail) || mail.endsWith("@"+accountDomain))) errors.push("Email Google không hợp lệ");
    const email=mail||toEmail(mssv), id=mssv.toLowerCase();
    const found=existing.find(s=>String(s.mssv||"").toLowerCase()===id || String(s.id||"").toLowerCase()===email);
    if(found) errors.push("Đã có tài khoản"+(found.lop?" (lớp "+found.lop+")":"")+" — kiểm tra danh sách hiện có");
    const row={mssv,name,birth,phone,mail,email,errors};
    const mark=(map,k,label)=>{if(!k)return;if(map.has(k)){row.errors.push(label);const prev=map.get(k);if(!prev.errors.includes(label))prev.errors.push(label);}else map.set(k,row);};
    mark(seenId,id,"Trùng mã SV trong danh sách"); mark(seenEmail,email,"Trùng tên đăng nhập trong danh sách");
    return row;
  });
  return results;
}
