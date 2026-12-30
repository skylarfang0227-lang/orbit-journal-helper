using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Map=System.Collections.Generic.Dictionary<string,object>;

static class Markdown {
    static JavaScriptSerializer Json(){return new JavaScriptSerializer {MaxJsonLength=32*1024*1024,RecursionLimit=16};}
    static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
    const string Title="# ORBIT";
    const string Boundary="<!-- orbit:day -->";
    static string Escape(string s){return s.Replace("\\","\\\\").Replace("\r","\\r").Replace("\n","\\n").Replace("<","\\u003c");}
    static string Unescape(string s){
        return Regex.Replace(s,@"\\(\\|r|n|u003c)",m=>m.Value=="\\r"?"\r":m.Value=="\\n"?"\n":m.Value=="\\u003c"?"<":"\\");
    }
    public static byte[] Encode(byte[] data){
        var record=(Map)Json().DeserializeObject(Utf8.GetString(data));
        var tasks=(Map)record["tasks"];var notes=(Map)record["notes"];
        var md=new StringBuilder(Title+"\n");
        foreach(string date in tasks.Keys.Union(notes.Keys).OrderByDescending(k=>k)){
            md.Append("\n"+Boundary+"\n## "+date+"\n\n### 今日计划\n\n");
            if(tasks.ContainsKey(date))foreach(Map t in (object[])tasks[date]){
                md.Append((bool)t["done"]?"- [x] ":"- [ ] ");
                md.Append(Escape((string)t["name"]));
                if((string)t["time"]!="")md.Append(" <!-- time:"+t["time"]+" -->");
                if(t.ContainsKey("sample")&&true.Equals(t["sample"]))md.Append(" <!-- sample -->");
                md.Append("\n");
            }
            md.Append("\n### 我愿停止思考\n\n");
            if(notes.ContainsKey(date)){
                string text=((string)notes[date]).Replace("\r\n","\n");
                md.Append(Regex.Replace(text,@"(?m)^(\\*)<!-- orbit:day -->$",m=>"\\"+m.Value));
            }
            md.Append("\n");
        }
        return Utf8.GetBytes(md.ToString());
    }
    public static byte[] Decode(byte[] data){
        var notes=new Map();var tasks=new Map();
        var sections=Utf8.GetString(data).TrimStart('\uFEFF').Replace("\r\n","\n").Split(new[]{"\n"+Boundary+"\n"},StringSplitOptions.None);
        if(sections[0].Trim()!=Title)throw new FormatException();
        for(int i=1;i<sections.Length;i++){
            string part=sections[i];

            var match=Regex.Match(part,@"^## (\d{4}-\d{2}-\d{2})\n\n### 今日计划\n\n");
            if(!match.Success)throw new FormatException();
            string date=match.Groups[1].Value;
            if(tasks.ContainsKey(date))throw new FormatException();
            const string sep="\n### 我愿停止思考\n\n";
            int end=part.IndexOf(sep,match.Length,StringComparison.Ordinal);
            if(end<0)throw new FormatException();
            var list=new List<Map>();
            foreach(string line in part.Substring(match.Length,end-match.Length).Split('\n')){
                if(line.Trim()=="")continue;
                var item=Regex.Match(line,@"^- \[([ xX])\] (.*?)(?: <!-- time:(\d\d:\d\d) -->)?( <!-- sample -->)?$");
                if(!item.Success)throw new FormatException();
                var task=new Map{{"name",Unescape(item.Groups[2].Value)},{"done",item.Groups[1].Value!=" "},{"time",item.Groups[3].Value}};
                if(item.Groups[4].Success)task["sample"]=true;
                list.Add(task);
            }
            tasks[date]=list;
            string content=part.Substring(end+sep.Length);
            if(content.EndsWith("\n"))content=content.Substring(0,content.Length-1);
            if(content.Length>0)notes[date]=Regex.Replace(content,@"(?m)^\\(\\*<!-- orbit:day -->)$","$1");
        }
        return Utf8.GetBytes(Json().Serialize(new Map{{"notes",notes},{"tasks",tasks}}));
    }
}
