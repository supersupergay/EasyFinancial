import { readFileSync, writeFileSync } from 'node:fs'
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit'
const file = process.argv[2]
const exe = NtExecutable.from(readFileSync(file))
const res = NtExecutableResource.from(exe)
const ico = Data.IconFile.from(readFileSync('desktop/icon.ico'))
const group = Resource.IconGroupEntry.fromEntries(res.entries)[0]
Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  group.id,
  group.lang,
  ico.icons.map((x) => x.data),
)
const vi = Resource.VersionInfo.fromEntries(res.entries)[0]
vi.setFileVersion('1.0.0.0')
vi.setProductVersion('1.0.0.0')
for (const lang of vi.getAllLanguagesForStringValues()) {
  vi.setStringValues(lang, {
    FileDescription: '简财报 · 离线财务报表',
    ProductName: '简财报',
    InternalName: 'EasyFinancial',
    OriginalFilename: 'EasyFinancial.exe',
    CompanyName: 'EasyFinancial',
    LegalCopyright: 'EasyFinancial contributors',
  })
}
vi.outputToResourceEntries(res.entries)
res.outputResource(exe)
writeFileSync(file, Buffer.from(exe.generate()))
