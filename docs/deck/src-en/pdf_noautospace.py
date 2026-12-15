# Export PPTX to PDF via LibreOffice with Asian/Latin autospacing off (PowerPoint has none).
import sys, time, subprocess, os, tempfile, uno
from com.sun.star.beans import PropertyValue
src, out = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
prof = tempfile.mkdtemp(prefix='lo_')
p = subprocess.Popen(['soffice', f'-env:UserInstallation=file://{prof}', '--headless', '--norestore',
  '--accept=socket,host=127.0.0.1,port=2087;urp;'], env=dict(os.environ, SAL_USE_VCLPLUGIN='svp'))
ctx = None
for _ in range(60):
    try:
        lc = uno.getComponentContext(); r = lc.ServiceManager.createInstanceWithContext('com.sun.star.bridge.UnoUrlResolver', lc)
        ctx = r.resolve('uno:socket,host=127.0.0.1,port=2087;urp;StarOffice.ComponentContext'); break
    except Exception: time.sleep(0.5)
def pv(n, v): x = PropertyValue(); x.Name = n; x.Value = v; return x
desk = ctx.ServiceManager.createInstanceWithContext('com.sun.star.frame.Desktop', ctx)
doc = desk.loadComponentFromURL(uno.systemPathToFileUrl(src), '_blank', 0, (pv('Hidden', True),))
def fix_text(t):
    e = t.createEnumeration()
    while e.hasMoreElements():
        para = e.nextElement()
        try:
            para.ParaIsCharacterDistance = False
            if os.environ.get('DBG'): print('set', para.ParaIsCharacterDistance, para.getString()[:15])
        except Exception as ex:
            if os.environ.get('DBG'): print('err', ex)
def walk(shape):
    if os.environ.get('DBG'): print('shape', shape.ShapeType)
    if shape.supportsService('com.sun.star.drawing.GroupShape'):
        for i in range(shape.getCount()): walk(shape.getByIndex(i))
    try:
        m = shape.Model
        if os.environ.get('DBG'): print('model', m.Rows.Count, m.Columns.Count)
        for r in range(m.Rows.Count):
            for c in range(m.Columns.Count):
                cell = m.getCellByPosition(c, r); fix_text(cell.getText()); cell.setPropertyValue("ParaIsCharacterDistance", False) if False else None
    except Exception as ex:
        if 'Table' in shape.ShapeType: print('table fail', ex)
    try: fix_text(shape.Text)
    except Exception: pass
pages = doc.DrawPages
for i in range(pages.Count):
    pg = pages.getByIndex(i)
    for j in range(pg.Count): walk(pg.getByIndex(j))
doc.storeToURL(uno.systemPathToFileUrl(out), (pv('FilterName', 'impress_pdf_Export'),))
doc.close(True); p.terminate()
print(out)
