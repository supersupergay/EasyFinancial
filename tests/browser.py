"""Disconnect the browser and serve the built file from memory, without a web server."""
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
import os, json
from playwright.sync_api import sync_playwright
from zipfile import ZipFile
from io import BytesIO
from xml.etree import ElementTree as ET

with TemporaryDirectory() as tmp, sync_playwright() as pw:
    executable = os.getenv('CHROMIUM')
    browser = pw.chromium.launch(executable_path=executable or None)
    page = browser.new_context(offline=True,locale='zh-CN').new_page()
    page.set_default_timeout(4000)
    errors, requests = [], []
    page.on('pageerror',lambda err: errors.append(str(err)))
    page.on('request',lambda req: requests.append(req.url))
    path = Path('dist/EasyFinancial.html').resolve()
    url = path.as_uri()
    if executable:
        url = 'http://localhost/'
        page.route(url,lambda r:r.fulfill(path=path))
    page.goto(url)
    page.wait_for_selector('.status')
    def click(act):
        page.locator('[data-act="'+act+'"]').first.click()
    def save():
        page.click('dialog [type=submit]')
        page.wait_for_timeout(100)
        if page.locator('#error').count():
            assert not page.inner_text('#error'),page.inner_text('#error')
    def download(name,fn):
        with page.expect_download() as dl:
            fn()
        dst=Path(tmp)/name
        dl.value.save_as(dst)
        if name.endswith('.xlsx'):
            assert ZipFile(dst).testzip() is None
        return dst
    def create(name,month,standard="small"):
        click('switch')
        click('create')
        page.fill('[name=name]',name)
        page.select_option("[name=standard]",standard)
        page.fill('[name=start]',month)
        save()
    def upload(action,path,source=None):
        click(action)
        if action=='uploadForms':
            assert page.locator('dialog select').count()==1
            if source:
                page.select_option('[name=source]',source)
        page.set_input_files('[name=file]',path)
        if action=='uploadForms':
            label=page.inner_text('#reportFileName')
            assert label==path.name and not page.locator('[name=file]').evaluate('(input)=>input.multiple')
        save()
        page.wait_for_selector('dialog h2:text("确认")')
        save()
    def quarterly(year,month,filename):
        click('period')
        click('quarter:'+year+'-'+month)
        assert '季度' in page.inner_text('.period')
        click('nav:4')
        assert page.input_value('#reportMode')=='quarter'
        click('nav:4')
        assert '本季度金额' in page.inner_text('.paper')
        click('export')
        page.select_option('[name=scope]','0')
        excel=download(filename+'.xlsx',save)
        click('export')
        page.select_option('[name=scope]','0')
        page.select_option('[name=format]','print')
        save()
        pdf=Path(tmp)/(filename+'.pdf')
        page.pdf(path=pdf,prefer_css_page_size=True)
        assert page.locator('#print .paper').count()==3
        return [excel,pdf]
    def convert(pdf, name):
        original=active()
        click('pdfToExcel')
        page.set_input_files('[name=pdf]',pdf)
        output=download(name+'.xlsx',save)
        assert '核对.xlsx' in page.inner_text('#auditStatus')
        assert active()==original
        click('close')
        return output
    def active():
        page.locator('.status').filter(has_text='正在保存').wait_for(state='hidden')
        return page.evaluate("""async () => {
            const read = r => new Promise(ok=>r.onsuccess=()=>ok(r.result))
            const db = await read(indexedDB.open('easyfinancial.v2'))
            const tx = db.transaction(['books','meta'])
            const meta = await read(tx.objectStore('meta').get('state'))
            const book = await read(tx.objectStore('books').get(meta.active))
            db.close()
            return book
        }""")
    try:
        assert '示例账套' in page.inner_text('body')
        create('模拟商店','2025-01')
        page.fill('[data-key="1"]','100.20')
        page.fill('[data-key="48"]','100.20')
        click('saveOpen')
        click('nav:1')
        click('add')
        page.fill('[name=date]','2025-01-02')
        page.fill('[name=amount]','20.30')
        page.fill('[name=desc]','一笔服务费')
        save()
        assert '20.30' in page.inner_text('.table')
        click('edit:0')
        page.fill('[name=amount]','21.30')
        save()
        click('add')
        page.select_option('[name=type]','自定义分录')
        page.select_option('[name=k]','b36')
        page.fill('[name=amount]','1.27')
        save()
        page.reload()
        page.wait_for_selector('.status')
        assert '122.77' in page.inner_text('.cards')
        click('export')
        forms=download('forms.xlsx',save)
        assert 'xl/worksheets/sheet3.xml' in ZipFile(forms).namelist()
        click('nav:1')
        rows=download('rows.xlsx',lambda:click('rows'))
        click('delete:1')
        save()
        assert len(active()['entries'])==1
        upload('import',rows)
        assert len(active()['entries'])==2
        click('nav:7')
        backup=download('backup.json',lambda:click('backup'))
        previous=active()
        upload('restore',backup)
        assert active()['entries']==previous['entries'] and previous['id']!=active()['id']
        create('模拟商店','2025-02')
        upload('uploadForms',forms)
        click('saveOpen')
        assert active()['open']['b']['1']==12277
        assert active()['open']['y']['1']==10020
        assert active()['open']['c']['1']==2257
        assert active()['open']['p']['1']==2130
        click('past:prior')
        assert '122.77' in page.inner_text('.pastTable')
        page.click('dialog [data-kind=p]')
        assert '本年累计金额' in page.inner_text('.pastTable') and '21.30' in page.inner_text('.pastTable')
        click('close')
        click('nav:3')
        assert '122.77' in page.inner_text('.paper')
        click('nav:4')
        assert '21.30' in page.inner_text('.paper')
        click('nav:5')
        assert '22.57' in page.inner_text('.paper')
        click('nav:0')
        click('period')
        click('month:2025-12')
        click('export')
        page.select_option('[name=format]','print')
        save()
        assert page.locator('#print .paper').count()==3
        assert len(page.pdf(prefer_css_page_size=True))>10000
        small=quarterly('2025','06','small')
        create('模拟商店','2025-07')
        upload('uploadForms',small[1])
        click('saveOpen')
        assert active()['open']['b']['1']==12277
        create('示例甲','2025-01','general')
        click('nav:1')
        for month,t,v in [('01','股东出资','1000'),('03','销售收款','500'),('04','预收货款','200'),('05','合同负债转收入','123.45'),('06','确认使用权资产','300'),('06','使用权资产折旧','20'),('06','计提租赁利息','10'),('06','支付租赁款','40')]:
            click('add')
            page.fill('[name=date]','2025-'+month+'-08')
            page.select_option('[name=type]',t)
            page.fill('[name=amount]',v)
            save()
        click('span:quarter')
        assert page.inner_text('h1')=='账目流水' and page.inner_text('#count')=='共 6 笔'
        click('nav:0')
        assert '本季度收入' in page.inner_text('.cards') and '93.45' in page.inner_text('.cards')
        assert page.locator('.tick').count()==3
        click('period')
        click('annual:2025')
        assert '全年收入' in page.inner_text('.cards') and '593.45' in page.inner_text('.cards')
        assert page.locator('.tick').count()==12
        click('nav:1')
        assert page.inner_text('#count')=='共 8 笔'
        page.fill('#query','折旧')
        assert page.inner_text('#count')=='共 1 笔'
        page.fill('#query','')
        with ZipFile(download('yearly.xlsx',lambda:click('rows'))) as wb:
            assert len(ET.fromstring(wb.read('xl/worksheets/sheet1.xml')).findall('.//{*}row'))==9
        click('edit:1')
        assert page.input_value('[name=date]')=='2025-03-08'
        save()
        assert page.inner_text('.period')=='2025年' and page.inner_text('#count')=='共 8 笔'
        q1=quarterly('2025','03','general1')
        q2=quarterly('2025','06','general2')
        assert '93.45' in page.inner_text('.paper') and '593.45' in page.inner_text('.paper')
        with ZipFile(q2[0]) as ledger:
            assert '核对清单' in ledger.read('xl/workbook.xml').decode()
            assert 'ROUND(SUM(D7,D8' in ledger.read('xl/worksheets/sheet1.xml').decode()
            assert 'COUNTIF' in ledger.read('xl/worksheets/sheet4.xml').decode()
        converted=convert(q2[1],'converted')
        with ZipFile(converted) as workbook:
            names=workbook.read('xl/workbook.xml').decode()
            assert all(title in names for title in ['现金流量表','利润表','资产负债表','核对清单','PDF 原文'])
            assert '计算不符 0 处' in workbook.read('xl/sharedStrings.xml').decode()
            assert 'ROUND(SUM(' in workbook.read('xl/worksheets/sheet3.xml').decode()
            assert 'conditionalFormatting' in workbook.read('xl/worksheets/sheet1.xml').decode()
        for file in [*q2,converted]:
            create('示例甲','2025-07','general')
            upload('uploadForms',file)
            click('saveOpen')
            data=active()['open']
            assert data['b']['1']==166000 and data['b']['26']==28000 and data['b']['53']==27000
            assert data['b']['41']==7655 and data['b']['70']==59345
            assert data['p']['1']==62345 and data['c']['34']==0 and data['c']['29']==4000
        create('示例甲','2025-07','general')
        upload('uploadForms',q1[1],source='quarter1')
        click('saveOpen')
        assert '待补齐' in page.inner_text('.openingStats')
        assert '2025年二季报' in page.inner_text('.missingReports')
        assert '数据不符' not in page.inner_text('#openSummary')
        assert active()['open']['quarters']['2025-Q1']['b'][1]==150000
        assert not active()['open']['b'].get('1')
        page.reload()
        page.wait_for_selector('.status')
        click('nav:2')
        assert '缺少导入' in page.inner_text('#openSummary')
        upload('uploadForms',q2[0],source='quarter2')
        assert '校验通过' in page.inner_text('.openingStats')
        click('past:quarter2')
        assert '尚未保存' in page.inner_text('.pastHint')
        click('close')
        assert page.locator('.missingReports').count()==0
        click('saveOpen')
        assert active()['open']['p']['1']==62345 and active()['open']['b']['1']==166000
        assert len(active()['open']['quarters'])==2
        page.reload()
        page.wait_for_selector('.status')
        click('nav:2')
        before=active()
        click('past:quarter2')
        assert '1,660.00' in page.inner_text('.pastTable')
        assert '尚未保存' not in page.inner_text('.pastHint')
        page.click('dialog [data-kind=p]')
        assert '本季度金额' in page.inner_text('.pastTable') and '本年累计金额' in page.inner_text('.pastTable')
        assert '93.45' in page.inner_text('.pastTable') and '593.45' in page.inner_text('.pastTable')
        page.select_option('.pastHead select','quarter1')
        assert '500.00' in page.inner_text('.pastTable')
        page.click('dialog [data-kind=c]')
        assert '1,500.00' in page.inner_text('.pastTable')
        assert not page.locator('.pastTable input').count()
        click('close')
        assert before==active()
        create('示例甲','2026-01','general')
        upload('uploadForms',q2[1],source='compare2')
        click('saveOpen')
        assert active()['open']['comparisons']['2025-Q2']['p'][24]==9345
        click('past:compare2')
        assert '1,660.00' in page.inner_text('.pastTable')
        page.click('dialog [data-kind=p]')
        assert '93.45' in page.inner_text('.pastTable')
        click('close')
        click("nav:0")
        click('period')
        click('quarter:2026-06')
        click('nav:4')
        assert '93.45' in page.inner_text('.paper')
        # An unrelated PDF must not silently replace any opening data.
        before=active()
        click('nav:2')
        click('uploadForms')
        page.set_input_files('[name=file]',q1[1])
        save_button=page.locator('dialog [type=submit]')
        save_button.click()
        page.wait_for_selector('dialog #error:not(:empty)')
        assert active()==before
        click('close')
        click('nav:0')
        sample=browser.new_page(offline=True)
        sample.set_content("""<!doctype html><html lang="zh-CN"><style>table{width:100%;table-layout:fixed;text-align:center}</style>
          <table><tr><th>日期</th><th>业务类别</th><th>摘要</th><th>金额</th></tr>
          <tr><td>2026-06-03</td><td>销售收款</td><td>测试项目</td><td>2,222.13</td></tr></table></html>""")
        ledger=Path(tmp)/'ledger.pdf'
        sample.pdf(path=ledger,format='A4')
        click('nav:1')
        upload('import',ledger)
        assert active()['entries'][-1]['amount']==222213
        sample.set_content('<body><canvas></canvas></body>')
        scan=Path(tmp)/'scan.pdf'
        sample.pdf(path=scan)
        click('import')
        page.set_input_files('[name=file]',scan)
        page.click('dialog [type=submit]')
        page.wait_for_selector('dialog #error:not(:empty)')
        assert '无可识别文字' in page.inner_text('#error')
        click('close')
        # Fictional three-page tax filing. The submission date belongs to the next year.
        def tax_page(title, code, header, rows):
            return f"""<section><h3>{title}（适用已执行新金融准则、新收入准则和新租赁准则的一般企业）</h3>
                <div>会企0{code}表</div>
                <div>纳税人识别号：测试编号　税款所属期起止：2025-10-01至2025-12-31</div>
                <div>编制单位：示例甲　报送日期：2026-03-24　单位：元</div>
                <table><tr>{header}</tr>{rows}</table></section>"""
        def tax_rows(rows):
            return ''.join('<tr>'+''.join(f'<td>{c}</td>' for c in row)+'</tr>' for row in rows)
        balance = tax_rows([
            ['流动资产：','','','流动负债：','',''],
            ['货币资金','1,234.56','1,000.00','短期借款',0,0],
            ['交易性金融资产',0,0,'交易性金融负债',0,0],
            ['流动资产合计','1,234.56','1,000.00','流动负债合计',0,0],
            ['非流动资产合计',0,0,'负债合计',0,0],
            ['','','','实收资本（或股本）','1,000.00','1,000.00'],
            ['','','','未分配利润','234.56',0],
            ['','','','所有者权益（或股东权益）合计','1,234.56','1,000.00'],
            ['资产总计','1,234.56','1,000.00','负债和所有者权益（或股东权益）总计','1,234.56','1,000.00'],
        ])
        profit = tax_rows([[k,'234.56',0] for k in ['一、营业收入','二、营业利润','三、利润总额','四、净利润']])
        profit += tax_rows([['（一）持续经营净利润','234.56',0],['（二）终止经营净利润',0,0]])
        cash = tax_rows([[k,v,0] for k,v in [
            ('销售商品、提供劳务收到的现金','200.00'),('收到的其他与经营活动有关的现金','40.56'),
            ('支付的其他与经营活动有关的现金','6.00'),('经营活动产生的现金流量净额','234.56'),
            ('投资活动产生的现金流量净额',0),('筹资活动产生的现金流量净额',0),
            ('五、现金及现金等价物净增加额','234.56'),('加：期初现金及现金等价物余额','1,000.00'),
            ('六、期末现金及现金等价物余额','1,234.56')]])
        pair='<th>期末<br>余额</th><th>上年年末<br>余额</th>'
        bs_header=f'<th style="width:25%">资　产</th>{pair}<th style="width:25%">负债和所有者权益（或股东权益）</th>{pair}'
        flow_header='<th style="width:55%">项　目</th><th>本期金额</th><th>上期金额</th>'
        sample.set_content("""<!doctype html><html lang="zh-CN"><style>body{font-size:13px}
            section+section{break-before:page}table{width:100%;table-layout:fixed;border-collapse:collapse}
            td,th{padding:4px;border:1px solid}td{text-align:right}td:first-child,td:nth-child(4){text-align:left}
            </style>""" + tax_page('资产负债表',1,bs_header,balance)
            + tax_page('利润表',2,flow_header,profit) + tax_page('现金流量表',3,flow_header,cash)+'</html>')
        tax_file=Path(tmp)/'tax.pdf'
        sample.pdf(path=tax_file,format='A4')
        original_html=sample.content()
        # One PDF text run spans the last asset amount and the liability label.
        joined_html=original_html.replace('<td>1,000.00</td><td>流动负债合计</td>',
            '<td style="text-align:left;white-space:nowrap">1,000.00流动负债合计</td><td></td>')
        assert joined_html!=original_html
        sample.set_content(joined_html)
        joined=Path(tmp)/'joined.pdf'
        sample.pdf(path=joined,format='A4')
        with ZipFile(convert(joined,'joined')) as wb:
            strings=[''.join(si.itertext()) for si in ET.fromstring(wb.read('xl/sharedStrings.xml'))]
            sheet=ET.fromstring(wb.read('xl/worksheets/sheet1.xml'))
            row=sheet.find('.//{*}row[@r="7"]')
            def printed(c):
                value=c.findtext('{*}v')
                return strings[int(value)] if c.get('t')=='s' else float(value)
            assert [printed(c) for c in row]==['流动资产合计',1234.56,1000,'流动负债合计',0,0]
            assert '未匹配到报表项目' not in wb.read('xl/sharedStrings.xml').decode()

        sample.set_content(original_html.replace('期末现金及现金等价物余额</td><td>1,234.56','期末现金及现金等价物余额</td><td>1,235.56'))
        wrong=Path(tmp)/'wrong.pdf'
        sample.pdf(path=wrong,format='A4')
        flagged=convert(wrong,'flagged')
        with ZipFile(flagged) as wb:
            assert '1235.56' in wb.read('xl/worksheets/sheet3.xml').decode()
            assert '计算不符 1 处' in wb.read('xl/sharedStrings.xml').decode()
            assert '现金口径差异' in wb.read('xl/sharedStrings.xml').decode()
            assert any('原值减核对值 1.00 元' in wb.read(n).decode() for n in wb.namelist() if 'comments' in n and n.endswith('.xml'))
        # Equity statement between the profit statement and cash flow statement.
        equity_html=('<section><h3>所有者权益变动表（适用执行企业会计准则的一般企业）</h3>'
            '<table><tr><th>项目</th><th>行次</th><th>本期金额</th><th>上期金额</th></tr>'
            +tax_rows([['上年年末余额',1,'987.65',0]])+'</table></section>')
        cash_start='<section><h3>现金流量表'
        # The two right-hand totals wrap at different positions with centered amounts.
        wrapped=original_html.replace('负债和所有者权益（或股东权益）总计','负债和所有者<br>权益（或股<br>东权益）总计')
        wrapped=wrapped.replace('所有者权益（或股东权益）合计','所有者权益（或股东<br>权益）合计')
        investments=tax_rows([['收回投资收到的现金','27.31',0],['投资活动现金流入小计','27.31',0],
            ['购建固定资产、无形资产和<br>其他长期资产所支付的现金','27.31',0],['投资活动现金流出小计','27.31',0]])
        marker='<tr><td>投资活动产生的现金流量净额'
        wrapped=wrapped.replace(marker,investments+marker)
        sample.set_content(wrapped.replace(cash_start,equity_html+cash_start))
        with_equity=Path(tmp)/'equity'/tax_file.name
        with_equity.parent.mkdir()
        sample.pdf(path=with_equity,format='A4')
        converted=convert(with_equity,'equity')
        with ZipFile(converted) as wb:
            strings=wb.read('xl/sharedStrings.xml').decode()
            assert '已跳过第 3 页的所有者权益变动表' in strings
            assert '负债和所有者权益（或股东权益）总计' in strings
            assert '购建固定资产、无形资产和其他长期资产所支付的现金' in strings
            assert '未匹配到报表项目' not in strings
            assert '987.65' not in wb.read('xl/worksheets/sheet2.xml').decode()
            assert '40.56' in wb.read('xl/worksheets/sheet3.xml').decode()
        create('示例甲','2026-01','general')
        click('uploadForms')
        page.select_option('[name=source]','compare4')
        page.set_input_files('[name=file]',with_equity)
        save()
        page.wait_for_selector('.review')
        assert '已跳过第 3 页的所有者权益变动表' in page.inner_text('dialog')
        save()
        click('saveOpen')
        compare=active()['open']['comparisons']['2025-Q4']
        assert compare['p'][1]==23456 and compare['c'][3]==4056
        assert compare['c'][17]==2731 and compare['c'][21]==2731
        # A numbered profit statement and cash flow statement on pages 2 and 3.
        def numbered_pdf(number,first='本期金额',second='上期金额'):
            header=f'<th style="width:45%">项目</th><th style="width:10%">{number}</th><th>{first}</th><th>{second}</th>'
            html=original_html
            for content in [profit,cash]:
                numbered=''.join('<tr>'+row.replace('</td>',f'</td><td>{i}</td>',1)
                    for i,row in enumerate(content.split('<tr>')[1:],1))
                html=html.replace(content,numbered)
            html=html.replace(flow_header,header)
            sample.set_content(html)
            target=Path(tmp)/'numbered.pdf'
            sample.pdf(path=target,format='A4')
            return target
        for label in ['栏次','行次']:
            numbered=numbered_pdf(label)
            converted=convert(numbered,'numbered-'+label)
            with ZipFile(converted) as wb:
                assert label in wb.read('xl/sharedStrings.xml').decode()
                assert '234.56' in wb.read('xl/worksheets/sheet2.xml').decode()
            create('示例甲','2026-01','general')
            upload('uploadForms',numbered,'compare4')
            click('saveOpen')
            compare=active()['open']['comparisons']['2025-Q4']
            assert compare['p'][1]==23456 and compare['c'][3]==4056
        unknown=numbered_pdf('栏次','金额甲','金额乙')
        before=active()
        click('pdfToExcel')
        page.set_input_files('[name=pdf]',unknown)
        for n in [2,3]:
            save()
            page.wait_for_selector(f'[data-pdf-page="{n}"]')
            for i,label in enumerate(['栏次','本期金额','上期金额']):
                page.select_option(f'#col-{n}-{i}',label)
        download('confirmed.xlsx',save)
        assert active()==before
        page.set_input_files('[name=pdf]',tax_file)
        assert page.locator('.pdfColumns').count()==0
        # Batch jobs isolate column choices and broken files, even for duplicate basenames.
        assert page.locator('[name=pdf]').evaluate('(input)=>input.multiple')
        duplicate=Path(tmp)/'copy'/tax_file.name
        duplicate.parent.mkdir()
        duplicate.write_bytes(wrong.read_bytes())
        page.set_input_files('[name=pdf]',[with_equity,unknown,scan,duplicate])
        assert page.locator('.batchRow').count()==4
        archive=download('partial.zip',save)
        with ZipFile(archive) as bundle:
            assert bundle.namelist()==['tax_核对.xlsx','tax_核对 (2).xlsx'],bundle.namelist()
            for i,item in enumerate(bundle.namelist()):
                with ZipFile(BytesIO(bundle.read(item))) as wb:
                    assert wb.testzip() is None
                    assert ('1235.56' in wb.read('xl/worksheets/sheet3.xml').decode())==bool(i)
        assert '已生成 2 份 · 待确认 1 份 · 失败 1 份' in page.inner_text('#auditStatus')
        assert '已跳过第 3 页的所有者权益变动表' in page.inner_text('.batchRow:nth-child(1)')
        assert '无可识别文字' in page.inner_text('.batchRow:nth-child(3)')
        download('individual.xlsx',lambda:page.locator('.batchRow button').first.click())
        for n in [2,3]:
            for i,label in enumerate(['栏次','本期金额','上期金额']):
                page.select_option(f'#col-1-{n}-{i}',label)
            archive=download('batch-'+str(n)+'.zip',save)
        with ZipFile(archive) as bundle:
            assert len(bundle.namelist())==3 and 'numbered_核对.xlsx' in bundle.namelist()
        assert active()==before
        click('close')
        sample.set_content(original_html)
        create('示例甲','2026-01','general')
        before=active()
        click('uploadForms')
        page.set_input_files('[name=file]',tax_file)
        page.click('dialog [type=submit]')
        page.wait_for_selector('dialog #error:not(:empty)')
        assert '2025年四季报' in page.inner_text('#error'),page.inner_text('#error')
        assert active()==before
        assert page.locator('dialog select').count()==1
        assert page.locator('[name=source] option').all_text_contents()==['2025年报','2025年四季报','2025年三季报','2025年二季报','2025年一季报']
        page.select_option('[name=source]',label='2025年四季报')
        save()
        page.wait_for_selector('.review')
        assert '2025年三季报' in page.inner_text('dialog .missingReports')
        assert '数据不符' not in page.inner_text('dialog')
        assert '来源单位　示例甲' in page.inner_text('dialog') and '报送日期' not in page.inner_text('dialog')
        save()
        click('saveOpen')
        assert active()['open']['b']['1']==123456 and active()['open']['lp']==before['open']['lp']
        quarter=active()['open']['comparisons']['2025-Q4']
        assert quarter['p'][1]==23456 and quarter['c'][34]==100000
        assert quarter['c'][3]==4056 and quarter['c'][8]==600
        assert 'yp' not in quarter and 'yc' not in quarter
        sample.set_content(sample.content().replace('2025-10-01','2025-01-01'))
        annual_file=Path(tmp)/'annual-all.pdf'
        sample.pdf(path=annual_file,format='A4')
        upload('uploadForms',annual_file)
        click('saveOpen')
        assert '校验通过' in page.inner_text('.openingStats')
        assert active()['open']['lp']['1']==23456 and active()['open']['lc']['34']==100000
        assert active()['open']['lc']['3']==4056 and active()['open']['lc']['8']==600
        # Real PDF import of an annual loss. Prior-year figures must stay in the other column.
        annual=Path(tmp)/'annual.pdf'
        def annual_profit(continuing):
            rows=tax_rows([[name,'(387.50)','1,125.87'] for name in
                ['一、营业收入','二、营业利润','三、利润总额','四、净利润']]+[
                ['（一）持续经营净利润（净亏损以“-”号填列）',continuing,'1,125.87'],
                ['（二）终止经营净利润（净亏损以“-”号填列）','0.00','0.00'],
                ['六、综合收益总额','0.00','1,125.87']])
            sample.set_content('<html lang="zh-CN"><style>table{table-layout:fixed;width:100%;font-size:13px}td{text-align:right}td:first-child{text-align:left}</style>'+
                tax_page('利润表',2,flow_header,rows).replace('2025-10-01','2025-01-01')+'</html>')
            sample.pdf(path=annual,format='A4')
            click('uploadForms')
            page.select_option('[name=source]','year')
            page.set_input_files('[name=file]',annual)
            page.click('dialog [type=submit]')
        create('示例乙','2026-04','general')
        annual_profit('0.00')
        page.wait_for_selector('dialog #error:not(:empty)')
        assert '编制单位不一致' in page.inner_text('#error')
        click('close')
        create('示例甲','2026-04','general')
        before=active()
        annual_profit('0.00')
        page.wait_for_selector('[name=confirmAdjustments]')
        assert '拟将持续经营净利润填为 -387.50 元' in page.inner_text('dialog')
        assert page.locator('.adjustments li').count()==2
        assert '综合收益总额' in page.inner_text('.adjustments')
        assert not page.is_checked('[name=confirmAdjustments]')
        page.click('dialog [type=submit]')
        assert page.is_visible('[name=confirmAdjustments]') and active()==before
        click('close')
        annual_profit('-387.49')
        page.wait_for_selector('dialog.editReport')
        assert '数据不符' in page.inner_text('dialog') and '缺少导入' not in page.inner_text('dialog')
        assert '相差 0.01 元' in page.inner_text('dialog') and active()==before
        page.fill('[aria-label^="（一）持续经营净利润"]','-387.50')
        save()
        page.wait_for_selector('.review')
        assert active()==before
        page.click('#editReport')
        page.click('#recalculate')
        save()
        page.wait_for_selector('.review')
        assert page.locator('[name=confirmAdjustments]').count()==0
        save()
        assert active()==before
        click('saveOpen')
        assert active()['open']['lp']['1']==-38750
        before=active()
        annual_profit('')
        page.wait_for_selector('[name=confirmAdjustments]')
        page.check('[name=confirmAdjustments]')
        save()
        assert active()==before
        click('saveOpen')
        assert active()['open']['lp']['1']==-38750 and active()['open']['lp']['26']==0
        click('nav:7')
        previous=active()
        upload('restore',download('history.json',lambda:click('backup')))
        assert active()['id']!=previous['id'] and active()['open']==previous['open']
        click('nav:2')
        click('past:year')
        page.click('dialog [data-kind=p]')
        assert '-387.50' in page.locator('.pastTable tr').filter(has_text='持续经营净利润').inner_text()
        click('close')
        assert active()['open']['p']==before['open']['p']
        # Partial PDFs, followed by an internally balanced but conflicting cash statement.
        create('示例甲','2025-04','general')
        def first_quarter_file(title,code,header,body):
            html=tax_page(title,code,header,body).replace('2025-10-01','2025-01-01').replace('2025-12-31','2025-03-31')
            sample.set_content('<html lang="zh-CN"><style>table{table-layout:fixed;width:100%;font-size:12px}td{text-align:right}td:first-child,td:nth-child(4){text-align:left}</style>'+html+'</html>')
            sample.pdf(path=tax_file,format='A4')
            click('uploadForms')
            page.set_input_files('[name=file]',tax_file)
            save()
            page.wait_for_selector('dialog .review')
        first_quarter_file('资产负债表',1,bs_header,balance)
        assert page.locator('.historyLinks').count()==0
        assert '现金流量表' in page.inner_text('dialog .missingReports')
        assert '数据不符' not in page.inner_text('dialog')
        save()
        click('saveOpen')
        assert '缺少导入' in page.inner_text('#toast')
        click('past:quarter1')
        assert page.locator('dialog [data-kind=p]').is_disabled()
        assert page.locator('dialog [data-kind=c]').is_disabled()
        click('close')
        assert '数据不符' not in page.inner_text('#openSummary')
        first_quarter_file('现金流量表',3,flow_header,cash.replace('1,000.00','1,001.00').replace('1,234.56','1,235.56'))
        assert '2025年一季报（利润表）' in page.inner_text('dialog .missingReports')
        assert '数据不符' in page.inner_text('dialog .warn') and '相差 1.00 元' in page.inner_text('dialog .warn')
        click('close')
        first_quarter_file('现金流量表',3,flow_header,cash)
        assert '数据不符' not in page.inner_text('dialog')
        save()
        first_quarter_file('利润表',2,flow_header,profit)
        assert page.locator('dialog .missingReports').count()==0
        save()
        click('saveOpen')
        assert '校验通过' in page.inner_text('.openingStats')
        assert active()['open']['b']['1']==123456
        sample.close()
        page.set_viewport_size({'width':390,'height':844})
        click('past:quarter1')
        assert page.locator('.pastDialog').evaluate('(d)=>d.scrollWidth<=d.clientWidth')
        click('close')
        page.set_viewport_size({'width':1440,'height':900})
        click('nav:0')
        page.set_viewport_size({'width':390,'height':844})
        assert page.evaluate('document.documentElement.scrollWidth')<=390
        click('span:year')
        assert '仅统计启用后' in page.inner_text('main')
        assert page.evaluate('document.documentElement.scrollWidth')<=390
        page.set_viewport_size({'width':1440,'height':900})
        create('模拟期间','2025-01','general')
        click('nav:0')
        click('period')
        click('month:2025-05')
        for kind, start, end, label in [
            ('year', date(2025,1,1), date(2025,12,31), '2025年'),
            ('quarter', date(2025,4,1), date(2025,6,30), '2025年第2季度'),
            ('month', date(2025,5,1), date(2025,5,31), '2025-05'),
        ]:
            click('span:'+kind)
            click('export')
            assert page.input_value('select[name=period]')==kind
            with page.expect_download() as dl:
                save()
            assert dl.value.suggested_filename==f'模拟期间_{label}_财务报表.xlsx',dl.value.suggested_filename
            with ZipFile(dl.value.path()) as wb:
                sheet=ET.fromstring(wb.read('xl/worksheets/sheet1.xml'))
                for ref,expected in [('D4',start),('H4',end)]:
                    serial=sheet.find(f'.//{{*}}c[@r="{ref}"]/{{*}}v').text
                    assert int(serial)==(expected-date(1899,12,30)).days,(kind,ref,serial)
            click('nav:4')
            assert page.input_value('#reportMode')==kind and page.is_visible('.paper')
            click('nav:0')
        assert active()['period']=='2025-05'
        # Remove the cumulative columns. Q2 alone must not export as a zero opening.
        import re
        only=Path(tmp)/'singleQ2.xlsx'
        with ZipFile(q2[0]) as src, ZipFile(only,'w') as dest:
            for filename in src.namelist():
                data=src.read(filename)
                if filename in ['xl/worksheets/sheet2.xml','xl/worksheets/sheet3.xml']:
                    data=re.sub(rb'<c r="[EF](?:[5-9]|[1-9][0-9]+)"[^>]*?(?:/>|>.*?</c>)',b'',data)
                dest.writestr(filename,data)
        create('示例甲','2025-07','general')
        upload('uploadForms',only,'quarter2')
        click('saveOpen')
        click('nav:0')
        click('span:year')
        assert '暂不能导出' in page.inner_text('.integrity')
        click('nav:3')
        assert '缺少导入' in page.inner_text('main')
        click('export')
        for fmt in ['excel','print']:
            page.select_option('[name=format]',fmt)
            page.click('dialog [type=submit]')
            assert '暂不能导出' in page.inner_text('#error')
        click('close')
        page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
        assert '缺少导入' in page.text_content('#print')
        click('nav:2')
        upload('uploadForms',q1[0],'quarter1')
        click('saveOpen')
        click('trace')
        assert 'singleQ2.xlsx' in page.inner_text('dialog')
        click('close')
        click('nav:3')
        assert '1,660.00' in page.inner_text('.paper')
        click('export')
        download('recovered.xlsx',save)
        # Integrated journal, VAT, export, recovery and migration checks.
        create('模拟销货','2020-01','general')
        click('nav:1')
        click('add')
        page.fill('[name=amount]','113')
        page.fill('[name=serial]','TEST001')
        page.check('[name=vat]')
        page.fill('[name=rate]','13')
        assert '税额 13.00' in page.inner_text('#taxPreview')
        save()
        e=active()['entries']
        assert [r['amount'] for r in e]==[10000,1300] and e[0]['group']==e[1]['group']
        click('compound')
        page.locator('#legs input').nth(0).fill('20')
        page.locator('#legs input').nth(1).fill('1.2')
        assert '21.20' in page.inner_text('#balanceLeg')
        save()
        assert len(active()['entries'])==4
        page.fill('#query','TEST001')
        assert '共 2 笔' in page.inner_text('#count')
        click('rows')
        filtered=download('filtered.xlsx',save)
        with ZipFile(filtered) as wb:
            assert len(ET.fromstring(wb.read('xl/worksheets/sheet1.xml')).findall('.//{*}row'))==3
        page.fill('#query','')
        click('delete:0')
        save()
        assert len(active()['entries'])==2
        upload('import',filtered)
        assert active()['entries'][-1]['serial']=='TEST001'
        click('import')
        page.set_input_files('[name=file]',filtered)
        save()
        assert page.locator('.repeat').count()==2
        click('close')
        click('nav:7')
        click('secure')
        page.fill('[name=password]','模拟测试口令123')
        page.fill('[name=repeat]','模拟测试口令123')
        secure=download('secure.json',save)
        assert '模拟销货' not in secure.read_text()
        click('restore')
        page.set_input_files('[name=file]',secure)
        save()
        page.fill('[name=password]','模拟测试口令123')
        save()
        page.wait_for_selector('dialog h2:text("确认恢复")')
        save()
        assert len(active()['entries'])==4
        click('period')
        click('month:2020-02')
        click('nav:6')
        page.locator('.listrow').filter(has_text='当前账套').locator('[data-act^="remove:"]').click()
        save()
        click('nav:0')
        assert '示例账套' in page.inner_text('.company') and page.is_visible('.cards')
        click('nav:7')
        click('snapshot:0')
        save()
        assert active()['name']=='模拟销货'
        migrated=browser.new_page(offline=True)
        if executable:
            migrated.route(url,lambda r:r.fulfill(path=path))
        old=json.dumps({'books':[active(),{'id':'bad'}],'active':'bad'})
        migrated.add_init_script("localStorage.setItem('easyfinancial.v1',"+json.dumps(old)+")")
        migrated.goto(url)
        migrated.wait_for_selector('.status')
        assert '模拟销货' in migrated.inner_text('.company')
        assert '已隔离 1' in migrated.inner_text('main')
        assert migrated.evaluate("localStorage.getItem('easyfinancial.v1')")==old
        migrated.close()
        # Opening the same database in another tab must not allow stale writes.
        stale=page.context.new_page()
        if executable:
            stale.route(url,lambda r:r.fulfill(path=path))
        stale.goto(url)
        stale.wait_for_selector('.status')
        click('period')
        click('month:2020-04')
        assert active()['period']=='2020-04'
        stale.click('[data-act=period]')
        stale.click('[data-act="month:2020-05"]')
        stale.locator('.status').filter(has_text='请备份').wait_for()
        assert active()['period']=='2020-04'
        stale.close()
        assert not errors,errors
        assert not [u for u in requests if not u.startswith('blob:') and u!=url],requests
        print('通过：价税拆分、复合分录及单号回读、筛选导出、缺报拦截、加密备份、删除恢复、损坏记录隔离与升级、并发写保护、按年季月查看概览及流水、往期报表只读查看、分次导入缺表和实际差异分别提示、单一期间选择、年报与四季报分开取数、上年利润分类补列确认与差额校验、三页税务报送 PDF、跨行表头、季末余额与同期比较、三项新准则、季报、两种制度 PDF 与 XLSX 回读、逐季汇总、同期比较、离线运行、建账、期初、增删改、自定义分录、持久化、Excel 三表及流水回读、去重、备份恢复、打印和窄屏。')
    except Exception:
        print(errors, page.locator('body').inner_text()[-400:])
        raise
    finally:
        browser.close()
