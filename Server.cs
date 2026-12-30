// Loopback-only host for Wallpaper Engine's Open from URL mode.
// Only the local wallpaper may read or atomically update the single, fixed data file.
using System;
using System.IO;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;

using System.Windows.Forms;
using System.Reflection;

partial class OrbitHost {
    const int Port = 48159;
    static readonly Semaphore Slots = new Semaphore(8,8);
    static void Listen(TcpListener server) {
        while (true) {
            Slots.WaitOne();
            TcpClient client;
            try{client=server.AcceptTcpClient();}catch(SocketException){return;}catch(ObjectDisposedException){return;}
            ThreadPool.QueueUserWorkItem(delegate {
                try { using (client) Serve(client); }
                catch (IOException) {} catch (SocketException) {} catch (UnauthorizedAccessException) {}
                catch (ArgumentException) {} catch(InvalidOperationException) {}
                finally { Slots.Release(); }
            });
        }
    }
    static string Header(string[] lines,string name){
        var key=name+": ";
        var matches=lines.Where(line=>line.StartsWith(key,StringComparison.OrdinalIgnoreCase)).ToArray();
        return matches.Length==1?matches[0].Substring(key.Length):"";
    }
    static readonly object DataLock=new object();
    const int MaxData=16*1024*1024;
    static string Revision(byte[] bytes){
        if(bytes.Length==0)return "empty";
        using(var hash=System.Security.Cryptography.SHA256.Create()){
            return BitConverter.ToString(hash.ComputeHash(bytes)).Replace("-","");
        }
    }
    static bool Valid(byte[] bytes){
        try{
            var json=new System.Web.Script.Serialization.JavaScriptSerializer {MaxJsonLength=MaxData,RecursionLimit=12};
            var obj=json.DeserializeObject(new UTF8Encoding(false,true).GetString(bytes)) as Dictionary<string,object>;
            if(obj==null || obj.Count!=2 || !obj.ContainsKey("tasks") || !obj.ContainsKey("notes"))return false;
            var notes=obj["notes"] as Dictionary<string,object>;
            var tasks=obj["tasks"] as Dictionary<string,object>;
            if(notes==null || tasks==null)return false;
            foreach(var k in notes.Keys.Concat(tasks.Keys)){
                DateTime parsed;
                if(!DateTime.TryParseExact(k,"yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture,System.Globalization.DateTimeStyles.None,out parsed))return false;
            }
            foreach(var value in notes.Values)if(!(value is string))return false;
            foreach(var list in tasks.Values){
                if(!(list is object[]))return false;
                foreach(var item in (object[])list){
                    var t=item as Dictionary<string,object>;
                    if(t==null || !t.ContainsKey("name") || !(t["name"] is string) ||
                       !t.ContainsKey("done") || !(t["done"] is bool) ||
                       !t.ContainsKey("time") || !(t["time"] is string))return false;
                    if(!System.Text.RegularExpressions.Regex.IsMatch((string)t["time"],@"^(?:\d\d:\d\d)?$"))return false;
                }
            }
            return true;
        }catch(ArgumentException){return false;}catch(InvalidOperationException){return false;}
    }
    static string Transfer(NetworkStream stream,string[] lines,bool write,out byte[] body,out string revision){
        body=new byte[0];revision="";
        if(Header(lines,"Origin")!="http://127.0.0.1:"+Port || Header(lines,"X-Orbit-Data")!="1" ||
           lines.Any(x=>x.StartsWith("Transfer-Encoding:",StringComparison.OrdinalIgnoreCase)))return "403 Forbidden";
        int length;
        if(!int.TryParse(Header(lines,"Content-Length"),out length)||length<0||length>MaxData||write!=(length>0))return "400 Bad Request";
        var data=new byte[length];
        for(int pos=0;pos<length;){
            int n=stream.Read(data,pos,length-pos);
            if(n<=0)return "400 Bad Request";
            pos+=n;
        }
        if(write&&!Valid(data))return "400 Bad Request";
        lock(DataLock){
            if(Header(lines,"X-Orbit-Vault")!=Vault)return "412 Precondition Failed";
            var info=new FileInfo(Store);
            if(!info.Exists)return "409 Conflict";
            if(info.Exists&&(info.Length==0||info.Length>MaxData||info.Attributes.HasFlag(FileAttributes.ReparsePoint)))return "409 Conflict";
            var old=info.Exists?File.ReadAllBytes(Store):new byte[0];
            revision=Revision(old);
            if(!write){
                if(!IsJournal(old))return "409 Conflict";
                try{body=Markdown.Decode(old);}catch(FormatException){return "409 Conflict";}catch(ArgumentException){return "409 Conflict";}
                if(!Valid(body)){body=new byte[0];return "409 Conflict";}
                return "200 OK";
            }
            data=Markdown.Encode(data);
            if(data.Length>MaxData)return "413 Payload Too Large";
            if(old.SequenceEqual(data))return "200 OK";
            if(revision!=Header(lines,"X-Orbit-Version"))return "409 Conflict";
            string tmp=Store+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{
                using(var file=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    file.Write(data,0,data.Length);file.Flush(true);
                }
                if(info.Exists)File.Replace(tmp,Store,null);
                else File.Move(tmp,Store);
            }finally{if(File.Exists(tmp))File.Delete(tmp);}
            revision=Revision(data);
            return "200 OK";
        }
    }
    static void Serve(TcpClient client) {
        client.ReceiveTimeout=2500;
        client.SendTimeout=4000;
        var stream=client.GetStream();
        var header=new StringBuilder();
        var limit=DateTime.UtcNow.AddSeconds(3);
        while(header.Length<16384 && DateTime.UtcNow < limit) {
            int ch=stream.ReadByte();
            if(ch<0) return;
            header.Append((char)ch);
            if(ch!=10 || !header.ToString().EndsWith("\r\n\r\n",StringComparison.Ordinal)) continue;
            string[] lines=header.ToString().Split(new[]{"\r\n"},StringSplitOptions.None);
            if(!Array.Exists(lines, line=>line.Equals("Host: 127.0.0.1:"+Port,StringComparison.OrdinalIgnoreCase))) return;
            string path=lines[0];
            bool worker=path=="GET /offline.js HTTP/1.1";
            bool home=path=="GET / HTTP/1.1",active=path=="GET /active HTTP/1.1";
            byte[] body;
            lock(DataLock){body=worker?Resource("offline.js"):home?Page:active?Encoding.ASCII.GetBytes(Vault):new byte[0];}
            string status=home||worker||active?"200 OK":"404 Not Found";
            bool compose=path=="POST /compose HTTP/1.1";
            bool data=path=="POST /read HTTP/1.1"||path=="POST /save HTTP/1.1";
            string revision="";
            if(data)status=Transfer(stream,lines,path=="POST /save HTTP/1.1",out body,out revision);
            if(compose && Header(lines,"X-Orbit-Vault")!=Vault)status="412 Precondition Failed";
            else if(compose){
                if(Header(lines,"Origin")!="http://127.0.0.1:"+Port || lines.Any(x=>x.StartsWith("Transfer-Encoding:",StringComparison.OrdinalIgnoreCase)))return;
                string id=Header(lines,"X-Orbit-Key"),action=Header(lines,"X-Orbit-Action"),field=Header(lines,"X-Orbit-Field"),text;
                int seen,length;
                if(!System.Text.RegularExpressions.Regex.IsMatch(id,"^[a-f0-9]{32}$") ||
                    !new[]{"open","poll","ack","close","show"}.Contains(action) ||
                    !new[]{"note","task","edit"}.Contains(field) ||
                    !int.TryParse(Header(lines,"Content-Length"),out length)||length<0||length>MaxData||
                    !int.TryParse(Header(lines,"X-Orbit-Seen"),out seen))return;
                byte[] initial=new byte[length];
                for(int pos=0;pos<length;){
                    int n=stream.Read(initial,pos,length-pos);
                    if(n<=0)return;
                    pos+=n;
                }
                int code=Composer.Request(action,id,field,Header(lines,"X-Orbit-Theme")=="day",Header(lines,"X-Orbit-Rect"),Encoding.UTF8.GetString(initial),seen,out text);
                status=code==200?"200 OK":code==204?"204 No Content":code==202?"202 Accepted":"409 Conflict";
                body=Encoding.UTF8.GetBytes(text);
            }
            string head="HTTP/1.1 "+status+"\r\nConnection: close\r\n"+
                "X-Orbit-Version: "+revision+"\r\nContent-Type: "+((data||compose)?"application/json":worker?"text/javascript":active?"text/plain":"text/html")+"; charset=utf-8\r\n"+
                "Content-Length: "+body.Length+"\r\nCache-Control: no-store\r\n"+
                "Content-Security-Policy: default-src 'self'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'\r\n"+
                "X-Content-Type-Options: nosniff\r\n\r\n";
            var bytes=Encoding.ASCII.GetBytes(head);
            stream.Write(bytes,0,bytes.Length);
            stream.Write(body,0,body.Length);
            return;
        }
    }
}
