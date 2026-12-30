// An ordinary foreground text control, active only after an explicit click in ORBIT.
using System;
using System.Drawing;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Linq;

sealed class Composer {
    static readonly object Gate=new object();
    static Composer current;
    readonly string key;
    readonly bool day,task,editing;
    readonly int[] rect;
    Form form;
    TextBoxBase fieldInput;
    string value,action="editing";
    int version,scroll;
    volatile bool closed,closing;
    DateTime finished;
    Composer(string id,string field,bool light,int[] area,string initial){
        key=id;day=light;task=field!="note";editing=field=="edit";rect=area;value=initial;
    }
    void Publish(string text,string outcome,bool final){
        lock(Gate){
            value=text.Replace("\r\n","\n");action=outcome;closed=final;
            if(final)finished=DateTime.UtcNow;
            version++;Monitor.PulseAll(Gate);
        }
    }
    void Dispatch(bool close){
        if(close)closing=true;
        if(form==null||!form.IsHandleCreated||closed)return;
        try{form.BeginInvoke((Action)delegate{
            if(form.IsDisposed||closed)return;
            if(close)form.Close();
            else FocusInput();
        });}catch(InvalidOperationException){}
    }
    void FocusInput(){
        if(closed||closing||form.IsDisposed||fieldInput==null||fieldInput.IsDisposed)return;
        form.ActiveControl=fieldInput;
        form.Activate();
        if(GetForegroundWindow()!=form.Handle)SetForegroundWindow(form.Handle);
        fieldInput.Focus();
    }
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern IntPtr GetForegroundWindow();
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetForegroundWindow(IntPtr window);
    bool HasKeyboard(){
        return form.Visible && GetForegroundWindow()==form.Handle && fieldInput.Focused;
    }
    public static int Request(string action,string id,string field,bool day,string area,string initial,int seen,out string text){
        text="";
        lock(Gate){
            if(current!=null&&current.closed&&(current.key!=id||DateTime.UtcNow-current.finished>TimeSpan.FromMinutes(2)))current=null;
            if(current==null&&action=="open"){
                int[] r;
                try{r=area.Split(',').Select(x=>int.Parse(x)).ToArray();}catch(Exception){return 409;}
                if(r.Length!=9||r.Any(x=>x<0||x>16777216)||r[7]>10000||r.Take(5).Any(x=>x>10000))return 409;
                current=new Composer(id,field,day,r,initial);
                var t=new Thread(current.Run);
                t.IsBackground=true;t.SetApartmentState(ApartmentState.STA);t.Start();
            }
            var c=current;
            if(c==null||c.key!=id)return 409;
            if(action=="ack"){if(c.closed)current=null;return 204;}
            if(action=="close"||action=="show"){
                if(action=="show"&&(c.closed||c.closing))return 409;
                c.Dispatch(action=="close");return 204;
            }
            if(!c.closed&&c.version==seen)Monitor.Wait(Gate,3500);
            if(!c.closed&&c.version==seen)return 202;
            text=new JavaScriptSerializer{MaxJsonLength=32*1024*1024}.Serialize(new{value=c.value,action=c.action,closed=c.closed,version=c.version,scroll=c.scroll});
            return 200;
        }
    }
    // Use the exact physical edges of the web control on the monitor that received the click.
    static int Px(int span,int n){return (int)Math.Round(span*n/10000.0);}
    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr h,int attr,ref int value,int size);
    [System.Runtime.InteropServices.DllImport("user32.dll",EntryPoint="SendMessageW")]
    static extern IntPtr MessageToEdit(IntPtr h,int msg,IntPtr w,IntPtr l);
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern uint GetDpiForWindow(IntPtr hwnd);
    sealed class InlineForm:Form {
        protected override CreateParams CreateParams{
            get{var p=base.CreateParams;p.ExStyle|=0x80;return p;} // tool window, no separate Alt-Tab tile
        }
        protected override void OnHandleCreated(EventArgs e){
            base.OnHandleCreated(e);
            int off=1;DwmSetWindowAttribute(Handle,3,ref off,4);
        }
    }
    sealed class Journal:RichTextBox {
        public bool Composing;
        public Action Committed;
        protected override void WndProc(ref Message m){
            if(m.Msg==0x10D)Composing=true;
            if(m.Msg==0x10E)Composing=false;
            if(m.Msg==0x302){Paste(DataFormats.GetFormat(DataFormats.UnicodeText));return;}
            base.WndProc(ref m);
            if(m.Msg==0x10E&&Committed!=null&&IsHandleCreated)BeginInvoke(Committed);
        }
        public void LineHeight(int line,int dpi){
            // PARAFORMAT2, PFM_LINESPACING, fixed size in twips. Set the default for new lines too.
            var bytes=new byte[188];
            Buffer.BlockCopy(BitConverter.GetBytes(188),0,bytes,0,4);
            Buffer.BlockCopy(BitConverter.GetBytes(0x100),0,bytes,4,4);
            Buffer.BlockCopy(BitConverter.GetBytes((int)Math.Round(line*1440.0/dpi)),0,bytes,164,4);
            bytes[170]=4;
            var pin=System.Runtime.InteropServices.GCHandle.Alloc(bytes,System.Runtime.InteropServices.GCHandleType.Pinned);
            try{SelectAll();MessageToEdit(Handle,0x447,IntPtr.Zero,pin.AddrOfPinnedObject());}
            finally{pin.Free();}
        }
        public int Offset(){
            return Math.Max(0,-GetPositionFromCharIndex(0).Y);
        }
        public void RestoreScroll(int y){
            var point=System.Runtime.InteropServices.Marshal.AllocHGlobal(8);
            try{
                System.Runtime.InteropServices.Marshal.WriteInt32(point,0,0);
                System.Runtime.InteropServices.Marshal.WriteInt32(point,4,y);
                MessageToEdit(Handle,0x4DE,IntPtr.Zero,point);
            }finally{System.Runtime.InteropServices.Marshal.FreeHGlobal(point);}
        }
    }
    Button Command(string text,int left,int width,int height,int size,Color bg,Color fg){
        var b=new Button{Text=text,Bounds=new Rectangle(left,0,width,height),BackColor=bg,ForeColor=fg,
            FlatStyle=FlatStyle.Flat,Cursor=Cursors.Hand,TabStop=false,Font=new Font("Microsoft YaHei UI",size,GraphicsUnit.Pixel)};
        b.FlatAppearance.BorderSize=0;
        b.FlatAppearance.MouseOverBackColor=day?Color.FromArgb(218,215,199):Color.FromArgb(57,58,52);
        return b;
    }
    void Run(){
        try{
            using(form=new InlineForm())
            using(var activation=new System.Windows.Forms.Timer{Interval=120}){
                var screen=Screen.FromPoint(Cursor.Position);
                var bounds=screen.Bounds;
                int x=Px(bounds.Width,rect[0]),y=Px(bounds.Height,rect[1]);
                int w=Px(bounds.Width,rect[0]+rect[2])-x,h=Px(bounds.Height,rect[1]+rect[3])-y;
                int em=Math.Max(8,Px(bounds.Height,rect[4])),line=Math.Max(em,Px(bounds.Height,rect[7]));
                if(w<50||h<10||em>256||line>512||x+w>bounds.Width+1||y+h>bounds.Height+1)throw new ArgumentException();
                var bg=ColorTranslator.FromHtml(day?(task?"#eeecdf":"#e3e1d3"):(task?"#1b1c19":"#161714"));
                var fg=ColorTranslator.FromHtml(day?"#30312b":"#e8e6d9");
                var dim=ColorTranslator.FromHtml(day?"#626156":"#afaea3");
                form.Text=task?(editing?"编辑计划":"添加计划"):"我愿停止思考";
                form.FormBorderStyle=FormBorderStyle.None;
                form.StartPosition=FormStartPosition.Manual;
                form.AutoScaleMode=AutoScaleMode.None;
                form.ShowInTaskbar=false;
                // An unactivated form can be obscured by the desktop. Keep it
                // clickable only during the initial, user-requested activation.
                form.TopMost=true;
                form.BackColor=bg;form.ForeColor=fg;
                form.Bounds=new Rectangle(bounds.Left+x,bounds.Top+y,w,h);
                string outcome=task?"cancel":"save";
                TextBoxBase input;
                Journal book=null;
                int cmd=Math.Min((int)Math.Round(2.8*em),w/6);
                if(task){
                    var name=new TextBox{Multiline=false,MaxLength=200,AutoSize=true};
                    input=name;
                    var save=Command("保存",w-cmd,cmd,h,(int)Math.Round(em*.82),bg,fg);
                    var cancel=Command("取消",w-2*cmd,cmd,h,(int)Math.Round(em*.82),bg,dim);
                    save.Click+=delegate{if(name.Text.Trim().Length==0){name.Focus();return;}outcome="save";form.Close();};
                    cancel.Click+=delegate{form.Close();};
                    form.Controls.AddRange(new Control[]{save,cancel});
                    form.AcceptButton=save;form.CancelButton=cancel;
                    if(editing){
                        var del=Command("删除",w-3*cmd,cmd,h,(int)Math.Round(em*.82),bg,dim);
                        form.Controls.Add(del);
                        del.Click+=delegate{if(del.Text=="删除"){del.Text="确定";return;}outcome="remove";form.Close();};
                    }
                }else{
                    book=new Journal{DetectUrls=false,Multiline=true,WordWrap=true,ScrollBars=RichTextBoxScrollBars.None,
                        MaxLength=16777216,EnableAutoDragDrop=false,AutoWordSelection=false,HideSelection=false};
                    input=book;
                }
                input.BorderStyle=BorderStyle.None;
                input.BackColor=bg;input.ForeColor=fg;
                input.Font=new Font("Microsoft YaHei UI",em,GraphicsUnit.Pixel);
                input.ImeMode=ImeMode.NoControl;
                input.AccessibleName=task?"计划名称":"手账正文";
                input.ShortcutsEnabled=true;
                input.Text=value;
                input.TabIndex=0;
                form.Controls.Add(input);
                fieldInput=input;
                form.ActiveControl=input;
                form.Load+=delegate{
                    // Reassert the physical rectangle after WinForms has created the per-monitor handle.
                    form.Bounds=new Rectangle(bounds.Left+x,bounds.Top+y,w,h);
                    MessageToEdit(input.Handle,0xD3,(IntPtr)3,IntPtr.Zero);
                    if(task){
                        int margin=(int)Math.Round(em*.55);
                        input.Bounds=new Rectangle(margin,Math.Max(0,(h-input.PreferredHeight)/2),w-margin-(editing?3:2)*cmd,input.PreferredHeight);
                        input.SelectAll();
                    }else{
                        book.Bounds=new Rectangle(0,0,w,h);
                        book.LineHeight(line,(int)GetDpiForWindow(book.Handle));
                        int start=Math.Min(book.TextLength,rect[5]),end=Math.Min(book.TextLength,rect[6]);
                        book.Select(start,Math.Max(0,end-start));
                        book.ClearUndo();
                        book.RestoreScroll(Px(bounds.Height,rect[8]));
                    }
                };
                bool initialized=false;
                if(book!=null){
                    book.TextChanged+=delegate{if(initialized&&!closed&&!book.Composing&&book.Text!=value)Publish(book.Text,"editing",false);};
                    book.Committed=delegate{if(!book.IsDisposed&&!closed&&!book.Composing&&book.Text!=value)Publish(book.Text,"editing",false);};
                    book.KeyDown+=delegate(object sender,KeyEventArgs e){
                        if(!book.Composing&&(e.KeyCode==Keys.Escape||(e.KeyCode==Keys.Enter&&e.Control))){
                            e.SuppressKeyPress=true;form.Close();
                        }
                    };
                }
                form.Deactivate+=delegate{
                    if(form.IsDisposed||form.Disposing||!form.IsHandleCreated)return;
                    form.BeginInvoke((Action)delegate{
                        if(!form.IsDisposed&&!form.ContainsFocus){
                            if(task&&input.Text.Trim().Length>0&&input.Text!=value)outcome="save";
                            form.Close();
                        }
                    });
                };
                form.FormClosing+=delegate{
                    if(task&&closing&&input.Text.Trim().Length>0&&input.Text!=value)outcome="save";
                    if(book!=null)scroll=(int)Math.Round(book.Offset()*10000.0/bounds.Height);
                    Publish(input.Text,outcome,true);
                };
                form.Activated+=delegate{
                    if(!closing&&!closed&&!input.IsDisposed&&!input.Focused){
                        form.ActiveControl=input;
                        input.Focus();
                    }
                };
                int checks=0;
                activation.Tick+=delegate{
                    if(closing||closed||form.IsDisposed){activation.Stop();return;}
                    bool foreground=GetForegroundWindow()==form.Handle;
                    if(foreground&&!input.Focused)input.Focus();
                    if(foreground&&form.TopMost)form.TopMost=false;
                    bool active=HasKeyboard();
                    if(version==0)Publish(value,active?"ready":"focus",false);
                    else if(active&&action=="focus")Publish(value,"ready",false);
                    if(active){activation.Stop();return;}
                    if(++checks>=100){
                        activation.Stop();
                        if(form.TopMost)form.TopMost=false;
                        if(!form.ContainsFocus||GetForegroundWindow()!=form.Handle)form.Close();
                    }
                };
                form.Shown+=delegate{
                    if(closing){form.Close();return;}
                    initialized=true;
                    FocusInput();
                    if(book!=null)book.RestoreScroll(Px(bounds.Height,rect[8]));
                    // Control.Focused can be true in a background input queue.
                    // Do not steal activation back if the user switches apps.
                    activation.Start();
                };
                Application.Run(form);
            }
        }catch(Exception){Publish(value,"error",true);}
    }
}
