using System;
using System.IO;
using System.Text;
using System.Linq;
using System.Threading;
using System.Net;
using System.Net.Sockets;
using System.Drawing;
using System.Windows.Forms;
using System.Reflection;

partial class OrbitHost {
    const string Title="Orbit journal Helper";
    static readonly string Config=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"OrbitJournalHelper","location.txt");
    static string Store;
    static volatile string Vault;
    static byte[] Page;
    static byte[] Resource(string name){
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using(var buffer=new MemoryStream()){stream.CopyTo(buffer);return buffer.ToArray();}
    }
    static string Text(string name){return Encoding.UTF8.GetString(Resource(name));}
    static bool IsJournal(byte[] raw){
        try{
            var decoded=Markdown.Decode(raw);
            if(!Valid(decoded))return false;
            var normalized=Encoding.UTF8.GetString(raw).TrimStart('\uFEFF').Replace("\r\n","\n");
            return normalized==Encoding.UTF8.GetString(Markdown.Encode(decoded));
        }catch(FormatException){return false;}catch(ArgumentException){return false;}catch(InvalidOperationException){return false;}
    }
    static void UseFile(string path,bool create){
        path=Path.GetFullPath(path);
        if(!String.Equals(Path.GetExtension(path),".md",StringComparison.OrdinalIgnoreCase)||path.StartsWith(@"\\")||path.Substring(2).Contains(":")||
           new DriveInfo(Path.GetPathRoot(path)).DriveType==DriveType.Network)
            throw new IOException("请在本机选择 .md 文件。");
        lock(DataLock){
            if(create){
                using(var file=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    var bytes=Encoding.UTF8.GetBytes("# ORBIT\n");file.Write(bytes,0,bytes.Length);file.Flush(true);
                }
            }
            var info=new FileInfo(path);
            if(!info.Exists||info.Length>MaxData||info.Attributes.HasFlag(FileAttributes.ReparsePoint)||info.IsReadOnly||!IsJournal(File.ReadAllBytes(path)))
                throw new IOException("请新建文件，或打开由 Orbit journal 创建且可写的 Markdown 文件。其他文档不会被覆盖。");
            string id=Revision(Encoding.UTF8.GetBytes(path.ToUpperInvariant()));
            var js=Text("sky.js")+"\n;\n"+Text("app.js")+"\n;\n"+Text("controls.js");
            var page=Encoding.UTF8.GetBytes(Text("index.html").Replace("{{CSS}}",Text("style.css")).Replace("{{MOON}}",Convert.ToBase64String(Resource("luna.webp"))).Replace("{{JS}}",js).Replace("{{VAULT}}",id));
            Directory.CreateDirectory(Path.GetDirectoryName(Config));
            File.WriteAllText(Config,path,Encoding.UTF8);
            Store=path;Page=page;Vault=id;
        }
    }
    static void Error(string s){MessageBox.Show(s,Title,MessageBoxButtons.OK,MessageBoxIcon.Warning);}
    static bool Choose(){
        using(var d=new SaveFileDialog{Title="新建手账或选择已有的 Orbit 手账（旧文件会保留）",Filter="Markdown (*.md)|*.md",FileName="OrbitData.md",DefaultExt="md",AddExtension=true,OverwritePrompt=false,RestoreDirectory=true}){
            if(Store!=null){d.InitialDirectory=Path.GetDirectoryName(Store);d.FileName=Path.GetFileName(Store);}
            while(d.ShowDialog()==DialogResult.OK){
                try{
                    bool exists=File.Exists(d.FileName);
                    if(exists&&MessageBox.Show("打开已有的 Orbit 手账并在后续编辑时自动保存？\n"+d.FileName,Title,MessageBoxButtons.OKCancel)!=DialogResult.OK)continue;
                    UseFile(d.FileName,!exists);
                    return true;
                }catch(Exception ex){Error(ex.Message);}
            }
        }
        return false;
    }
    static void Info(){
        MessageBox.Show("在 Wallpaper Engine 中选择「打开壁纸 → 从 URL 打开」并粘贴\nhttp://127.0.0.1:"+Port+"/\n\n当前手账（本机明文）\n"+Store+"\n\n右键托盘图标可更换文件。切换前请结束编辑并等待保存。原文件保留在原处。",Title);
    }
    [STAThread] static void Main(){
        Application.EnableVisualStyles();
        var server=new TcpListener(IPAddress.Loopback,Port);
        server.ExclusiveAddressUse=true;
        try{server.Start(8);}catch(SocketException){Error("助手已启动，或端口被占用。请检查系统托盘。");return;}
        bool first=true;
        try{
            if(File.Exists(Config)){UseFile(File.ReadAllText(Config,Encoding.UTF8),false);first=false;}
        }catch(Exception ex){Error(ex.Message);}
        if(first&&!Choose()){server.Stop();return;}
        using(var tray=new NotifyIcon{Icon=SystemIcons.Application,Text=Title,Visible=true}){
            var menu=new ContextMenuStrip();
            menu.Items.Add("查看保存位置和使用说明",null,delegate{Info();});
            menu.Items.Add("复制本机壁纸地址",null,delegate{try{Clipboard.SetText("http://127.0.0.1:"+Port+"/");}catch(Exception ex){Error(ex.Message);}});
            menu.Items.Add("选择 Markdown 文件…",null,delegate{if(Choose())Info();});
            menu.Items.Add("退出助手",null,delegate{Application.Exit();});
            tray.ContextMenuStrip=menu;tray.DoubleClick+=delegate{Info();};
            new Thread(new ThreadStart(delegate{Listen(server);})){IsBackground=true}.Start();
            if(first)Info();
            Application.Run();tray.Visible=false;server.Stop();
        }
    }
}