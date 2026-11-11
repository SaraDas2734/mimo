"""Mimo V2 reusable PDF composer. Requires reportlab; Graphviz optional for diagrams."""
import io, re, tempfile, uuid
from pathlib import Path
from xml.sax.saxutils import escape
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, TableStyle, Image, KeepTogether
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.utils import ImageReader

NAVY=colors.HexColor("#203B60")
TEAL=colors.HexColor("#187B86")
PALE=colors.HexColor("#EEF4F8")
GRAY=colors.HexColor("#586675")
PAGE_WIDTH=595.28

def fonts():
    pairs=[
      ("C:/Windows/Fonts/arial.ttf","C:/Windows/Fonts/arialbd.ttf"),
      ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf","/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
    ]
    for a,b in pairs:
        if Path(a).is_file() and Path(b).is_file():
            if "MimoV2" not in pdfmetrics.getRegisteredFontNames():
                pdfmetrics.registerFont(TTFont("MimoV2",a))
                pdfmetrics.registerFont(TTFont("MimoV2Bold",b))
            return "MimoV2","MimoV2Bold"
    raise RuntimeError("Install Arial or DejaVu Sans fonts for Unicode-safe PDFs.")

def styles():
    regular,bold=fonts()
    return {
      "title":ParagraphStyle("v2title",fontName=bold,fontSize=19,leading=25,textColor=NAVY,spaceAfter=10),
      "subtitle":ParagraphStyle("v2sub",fontName=regular,fontSize=9,leading=14,textColor=GRAY,spaceAfter=12),
      "module":ParagraphStyle("v2module",fontName=bold,fontSize=14,leading=19,textColor=NAVY,spaceBefore=15,spaceAfter=11),
      "topic":ParagraphStyle("v2topic",fontName=bold,fontSize=12,leading=17,textColor=NAVY,spaceBefore=13,spaceAfter=8),
      "label":ParagraphStyle("v2label",fontName=bold,fontSize=9,leading=13,textColor=TEAL,spaceBefore=8,spaceAfter=4),
      "body":ParagraphStyle("v2body",fontName=regular,fontSize=9,leading=15,spaceAfter=7),
      "small":ParagraphStyle("v2small",fontName=regular,fontSize=8,leading=12,textColor=GRAY,spaceAfter=5),
      "cell":ParagraphStyle("v2cell",fontName=regular,fontSize=8,leading=12),
      "cellhead":ParagraphStyle("v2cellhead",fontName=bold,fontSize=8,leading=12,textColor=colors.white),
    }

def para(value, style):
    # XML escaping keeps input from accidentally becoming ReportLab markup.
    return Paragraph(escape(str(value or "")).replace("\n","<br/>"),style)

def table(rows, s, max_width=493):
    if not rows or not all(isinstance(r,(list,tuple)) for r in rows): return None
    count=max(len(r) for r in rows)
    if not count or count>9: return None
    data=[]
    for i,row in enumerate(rows[:45]):
        style=s["cellhead"] if i==0 else s["cell"]
        data.append([para(row[j] if j<len(row) else "",style) for j in range(count)])
    t=Table(data,colWidths=[max_width/count]*count,repeatRows=1,hAlign="LEFT")
    t.setStyle(TableStyle([
      ("BACKGROUND",(0,0),(-1,0),NAVY),("ROWBACKGROUNDS",(0,1),(-1,-1),[colors.white,PALE]),
      ("VALIGN",(0,0),(-1,-1),"TOP"),("LINEBELOW",(0,0),(-1,-1),.25,colors.HexColor("#CFD8E0")),
      ("LEFTPADDING",(0,0),(-1,-1),7),("RIGHTPADDING",(0,0),(-1,-1),7),
      ("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6),
    ]))
    return t

def diagram_png(spec, output_dir):
    """Only renders diagrams from explicit structured data; never guesses subject facts."""
    try:
        from graphviz import Digraph
    except ImportError:
        return None
    if not isinstance(spec,dict):return None
    kind=spec.get("type")
    g=Digraph(format="png")
    g.attr(bgcolor="white",dpi="180",pad=".15",rankdir="LR" if kind=="state_machine" else "TB")
    g.attr("node",fontname="Arial",color="#203B60",fontsize="10")
    if kind=="state_machine":
        states=spec.get("states",[])
        edges=spec.get("transitions",[])
        if not isinstance(states,list) or not 1<=len(states)<=24 or not isinstance(edges,list) or len(edges)>90:return None
        ids={str(st) for st in states}
        if len(ids)!=len(states):return None
        start=str(spec.get("start_state",""))
        finals={str(x) for x in spec.get("final_states",[])}
        if start not in ids or not finals.issubset(ids):return None
        for st in states:g.node(str(st),shape="doublecircle" if str(st) in finals else "circle",style="filled",fillcolor="#E2ECF5")
        g.node("_start",label="",shape="point")
        g.edge("_start",start)
        for edge in edges:
            if not isinstance(edge,dict):return None
            src=str(edge.get("from",""));dst=str(edge.get("to",""))
            if src not in ids or dst not in ids:return None
            g.edge(src,dst,label=str(edge.get("symbol",""))[:50])
    elif kind=="flowchart":
        nodes=spec.get("nodes",[]);edges=spec.get("edges",[])
        if not isinstance(nodes,list) or not 2<=len(nodes)<=20 or not isinstance(edges,list) or len(edges)>40:return None
        ids={str(n.get("id")) for n in nodes if isinstance(n,dict)}
        if len(ids)!=len(nodes):return None
        for n in nodes:
            kind_=n.get("shape","box")
            g.node(str(n["id"]),label=str(n.get("label",""))[:90],shape="diamond" if kind_=="decision" else "box",style="rounded,filled" if kind_!="decision" else "filled",fillcolor="#EEF4F8")
        for e in edges:
            if not isinstance(e,dict) or str(e.get("from")) not in ids or str(e.get("to")) not in ids:return None
            g.edge(str(e["from"]),str(e["to"]),label=str(e.get("label",""))[:30])
    else:return None
    try:
        return Path(g.render(filename="diagram_"+uuid.uuid4().hex,directory=str(output_dir),cleanup=True))
    except Exception:
        return None

def add_image(story,path,max_width=490,max_height=245):
    try:
        w,h=ImageReader(str(path)).getSize()
        scale=min(max_width/w,max_height/h,1)
        story.append(Image(str(path),width=w*scale,height=h*scale,hAlign="CENTER"))
    except Exception:pass

def create_pdf(modules,title,subject_name="Subject"):
    """Compatible with existing backend create_pdf(modules,title,subject_name). Returns BytesIO."""
    s=styles();buf=io.BytesIO()
    doc=SimpleDocTemplate(buf,pagesize=(PAGE_WIDTH,841.89),leftMargin=51,rightMargin=51,topMargin=48,bottomMargin=49,title=title,author="mimo")
    story=[para(title,s["title"]),para(f"{subject_name} · Detailed Study Guide",s["subtitle"]),
           para("Contents",s["module"])]
    for module in modules:
        story.append(para(module.get("module_name","Module"),s["body"]))
    story.append(PageBreak())
    with tempfile.TemporaryDirectory(prefix="mimo_v2_") as tmp:
        for mi,module in enumerate(modules):
            if mi:story.append(PageBreak())
            story.append(para(module.get("module_name","Module"),s["module"]))
            for ti,topic in enumerate(module.get("topics",[]),1):
                story.append(para(f"{ti}. {topic.get('name','Topic')}",s["topic"]))
                fields=[
                  ("Definition","definition"),("Detailed Explanation","explanation"),
                  ("Key Concepts","key_points"),("Worked Example","example"),
                  ("Step-by-Step Solution","worked_solution"),("Exam Tips","exam_tips"),
                  ("Quick Revision","revision"),
                ]
                for heading,key in fields:
                    val=topic.get(key)
                    if not val:continue
                    story.append(para(heading,s["label"]))
                    if isinstance(val,list):
                        for item in val:
                            story.append(para("• "+str(item),s["body"]))
                    else:story.append(para(val,s["body"]))
                spec=topic.get("diagram")
                if spec:
                    png=diagram_png(spec,Path(tmp))
                    if png:
                        story.append(para("Visual Explanation",s["label"]))
                        add_image(story,png)
                        if spec.get("caption"):story.append(para(spec["caption"],s["small"]))
                    else:
                        story.append(para("Diagram unavailable or invalid; omitted to avoid misleading visuals.",s["small"]))
                transitions=topic.get("transition_table")
                if isinstance(transitions,list) and transitions and isinstance(transitions[0],dict):
                    keys=list(transitions[0])[:8]
                    rows=[keys]+[[str(r.get(k,"")) for k in keys] for r in transitions[:35] if isinstance(r,dict)]
                    t=table(rows,s)
                    if t:story.extend([para("Transition Table",s["label"]),t,Spacer(1,7)])
                questions=topic.get("questions",[])
                if questions:
                    story.append(para("Related Questions",s["label"]))
                    for q in questions:
                        if isinstance(q,dict):
                            story.append(para(q.get("question",""),s["body"]))
                            if q.get("source"):story.append(para("Source: "+str(q["source"]),s["small"]))
                story.append(Spacer(1,9))
        def footer(canvas,doc):
            canvas.saveState()
            canvas.setStrokeColor(colors.HexColor("#D5DFE7"))
            canvas.line(51,40,544,40)
            canvas.setFont(fonts()[0],8);canvas.setFillColor(GRAY)
            canvas.drawString(51,27,"mimo · Smart Study Guide")
            canvas.drawRightString(544,27,f"Page {doc.page}")
            canvas.restoreState()
        doc.build(story,onFirstPage=footer,onLaterPages=footer)
    buf.seek(0)
    return buf
