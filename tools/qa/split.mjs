import sharp from 'sharp';
const [f, rows] = process.argv.slice(2), p = `tools/qa/out/${f}.jpg`, m = await sharp(p).metadata(), n = +rows, h = Math.floor(m.height / n);
for (let i = 0; i < n; i++) await sharp(p).extract({ left: 0, top: i * h, width: m.width, height: h }).resize({ width: 1800 }).jpeg({ quality: 84 }).toFile(`tools/qa/out/${f}_${i}.jpg`);
console.log(m.width, m.height);
