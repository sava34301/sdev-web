// Windows on Windows, for sdev programs under `sdev run` (lang/stdlib/v2/screen.sdev).
//
// PowerShell and the .NET Framework are part of Windows, so nothing has to be installed. This
// C# program shows finished pictures in windows and says what the user does. It reads messages
// from its input, [size | kind, 1 byte | …], and writes events to its output, [size | kind |
// held | window | a | b | c | text]. Numbers have 4 bytes, the lowest first; the kinds of both
// are listed in screen.sdev (17: a reader for the blind asks what is in the window). It ends
// together with the program that started it. With SDEV_WINDOW_HIDDEN=1 its windows stay off the
// screen and never take the keyboard (scripts/test-window.mjs).
const PROGRAM = String.raw`
using System; using System.Collections.Generic; using System.Drawing; using System.Drawing.Drawing2D; using System.Drawing.Imaging; using System.IO; using System.Runtime.InteropServices; using System.Text; using System.Threading; using System.Windows.Forms;

public static class SdevHost {
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern uint GetDpiForSystem();
  [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int what, ref int v, int size);
  static Stream inp, outp; static readonly object gate = new object();
  static readonly Dictionary<int, SdevView> views = new Dictionary<int, SdevView>(); static Control main;

  public static void Go(Stream i) {
    inp = i; outp = Console.OpenStandardOutput();
    var t = new Thread(Run); t.SetApartmentState(ApartmentState.STA); t.Start(); t.Join();
  }
  static void Run() {
    int scale = 100;
    try { SetThreadDpiAwarenessContext(new IntPtr(-4)); scale = (int)GetDpiForSystem() * 100 / 96; } catch (EntryPointNotFoundException) { }
    Application.EnableVisualStyles();
    main = new Control(); main.CreateControl(); var force = main.Handle;
    int dark = 0;
    try { var k = Microsoft.Win32.Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1); if (k is int && (int)k == 0) dark = 1; } catch (Exception) { }
    Say(14, 0, 0, scale, dark, 0, "");
    var r = new Thread(Listen); r.IsBackground = true; r.Start();
    Application.Run();
  }
  public static void Say(int kind, int held, int window, int a, int b, int c, string text) {
    var t = Encoding.UTF8.GetBytes(text ?? ""); var m = new byte[22 + t.Length];
    Put(m, 0, 18 + t.Length); m[4] = (byte)kind; m[5] = (byte)held; Put(m, 6, window); Put(m, 10, a); Put(m, 14, b); Put(m, 18, c); t.CopyTo(m, 22);
    try { lock (gate) { outp.Write(m, 0, m.Length); outp.Flush(); } } catch (IOException) { Environment.Exit(0); }
  }
  static void Put(byte[] m, int at, int v) { m[at] = (byte)v; m[at + 1] = (byte)(v >> 8); m[at + 2] = (byte)(v >> 16); m[at + 3] = (byte)(v >> 24); }
  static byte[] Read(int n) {
    var b = new byte[n]; int k = 0;
    while (k < n) { int g = inp.Read(b, k, n - k); if (g <= 0) return null; k += g; }
    return b;
  }
  static void Listen() {
    while (true) {
      byte[] m = null;
      try { var s = Read(4); if (s != null) m = Read(BitConverter.ToInt32(s, 0)); } catch (IOException) { }
      if (m == null) Environment.Exit(0);
      try { main.Invoke((Action)(() => Do(m))); } catch (Exception e) { Console.Error.WriteLine("window helper: " + e.Message); }
    }
  }
  static SdevView Of(byte[] m) { SdevView v; views.TryGetValue(BitConverter.ToInt32(m, 1), out v); return v; }
  static string Text(byte[] m, int at) { return Encoding.UTF8.GetString(m, at, m.Length - at); }
  static void Do(byte[] m) {
    if (m[0] == 1) {
      int id = BitConverter.ToInt32(m, 1), w = BitConverter.ToInt32(m, 5), h = BitConverter.ToInt32(m, 9);
      var n = new SdevView(id, w, h, m[13] != 0 || Environment.GetEnvironmentVariable("SDEV_WINDOW_HIDDEN") == "1") { Text = Text(m, 14) }; views[id] = n; n.Show(); return;
    }
    if (m[0] == 6) { try { var t = Text(m, 1); if (t.Length > 0) Clipboard.SetText(t); else Clipboard.Clear(); } catch (ExternalException) { } return; }
    if (m[0] == 10) { var p = Text(m, 1).Split('\0'); Note(p[0], p.Length > 1 ? p[1] : ""); return; }
    var v = Of(m); if (v == null) return;
    switch (m[0]) {
      case 2: v.Paint_(m); break;
      case 3: v.Text = Text(m, 5); break;
      case 4: views.Remove(v.Id); v.Done = true; v.Close(); v.Dispose(); break;
      case 5: v.Cursor = m[5] == 1 ? Cursors.Hand : m[5] == 2 ? Cursors.IBeam : m[5] == 3 ? Cursors.SizeWE : m[5] == 4 ? Cursors.SizeNS : Cursors.Default; break;
      case 7: { var t = ""; try { t = Clipboard.GetText(); } catch (ExternalException) { } Say(11, 0, v.Id, 0, 0, 0, t); break; }
      case 8: v.Full(m[5] != 0); break;
      case 9: { int what = m[5]; var title = Text(m, 6); main.BeginInvoke((Action)(() => Ask(v, what, title))); break; }
      case 11: v.Things(Text(m, 5)); break;
      case 12: { int on = m[5]; try { DwmSetWindowAttribute(v.Handle, 20, ref on, 4); } catch (DllNotFoundException) { } break; }
    }
  }
  static void Ask(SdevView v, int what, string title) {
    string got = "";
    if (what == 2) { using (var d = new FolderBrowserDialog { Description = title }) if (d.ShowDialog(v) == DialogResult.OK) got = d.SelectedPath; }
    else using (var d = what == 1 ? (FileDialog)new SaveFileDialog() : new OpenFileDialog()) { d.Title = title; d.RestoreDirectory = true; if (d.ShowDialog(v) == DialogResult.OK) got = d.FileName; }
    Say(13, 0, v.Id, 0, 0, 0, got);
  }
  static NotifyIcon icon;
  static void Note(string title, string text) {
    if (icon == null) { icon = new NotifyIcon { Icon = SystemIcons.Information, Visible = true }; Application.ApplicationExit += (a, b) => icon.Dispose(); AppDomain.CurrentDomain.ProcessExit += (a, b) => icon.Dispose(); }
    icon.ShowBalloonTip(5000, title, text.Length > 0 ? text : " ", ToolTipIcon.None);
  }
}

public class SdevView : Form {
  public readonly int Id; public bool Done; readonly bool quiet; Bitmap back; bool full; Rectangle before; FormWindowState was; char high; bool told;
  public SdevView(int id, int w, int h, bool q) {
    Id = id; quiet = q; AutoScaleMode = AutoScaleMode.None; ClientSize = new Size(w, h); BackColor = Color.Black; KeyPreview = true;
    StartPosition = q ? FormStartPosition.Manual : FormStartPosition.CenterScreen; if (q) { Location = new Point(-20000, 0); ShowInTaskbar = false; }
    SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.Opaque | ControlStyles.ResizeRedraw, true);
    try { Icon = Icon.ExtractAssociatedIcon(Environment.GetEnvironmentVariable("SDEV_ICON") ?? ""); } catch (Exception) { }
  }
  protected override bool ShowWithoutActivation { get { return quiet; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; if (quiet) p.ExStyle |= 0x08000000; return p; } }
  static int Held() { var k = ModifierKeys; return ((k & Keys.Shift) != 0 ? 1 : 0) | ((k & Keys.Control) != 0 ? 2 : 0) | ((k & Keys.Alt) != 0 ? 4 : 0) | (GetKeyState(0x5B) < 0 || GetKeyState(0x5C) < 0 ? 8 : 0); }
  [DllImport("user32.dll")] static extern short GetKeyState(int k);
  void Tell(int kind, int a, int b, int c, string t) { if (!Done) SdevHost.Say(kind, Held(), Id, a, b, c, t); }

  public void Paint_(byte[] m) {
    int x = BitConverter.ToInt32(m, 5), y = BitConverter.ToInt32(m, 9), w = BitConverter.ToInt32(m, 13), h = BitConverter.ToInt32(m, 17), W = BitConverter.ToInt32(m, 21), H = BitConverter.ToInt32(m, 25);
    if (back == null || back.Width != W || back.Height != H) {
      var n = new Bitmap(W, H, PixelFormat.Format32bppRgb);
      if (back != null) { using (var g = Graphics.FromImage(n)) g.DrawImageUnscaled(back, 0, 0); back.Dispose(); }
      back = n;
    }
    var d = back.LockBits(new Rectangle(x, y, w, h), ImageLockMode.WriteOnly, PixelFormat.Format32bppRgb);
    for (int r = 0; r < h; r++) Marshal.Copy(m, 29 + r * w * 4, new IntPtr(d.Scan0.ToInt64() + (long)r * d.Stride), w * 4);
    back.UnlockBits(d); Invalidate(new Rectangle(x, y, w, h));
  }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; var c = e.ClipRectangle;
    if (back == null) { g.FillRectangle(Brushes.Black, c); return; }
    var part = Rectangle.Intersect(c, new Rectangle(0, 0, back.Width, back.Height));
    g.CompositingMode = CompositingMode.SourceCopy; g.InterpolationMode = InterpolationMode.NearestNeighbor; g.PixelOffsetMode = PixelOffsetMode.Half;
    if (!part.IsEmpty) g.DrawImage(back, part, part, GraphicsUnit.Pixel);
    if (c.Right > back.Width || c.Bottom > back.Height) // it grew, and the new picture is not here yet
      using (var b = new SolidBrush(back.GetPixel(back.Width - 1, back.Height - 1))) { g.FillRectangle(b, back.Width, 0, Math.Max(0, ClientSize.Width - back.Width), ClientSize.Height); g.FillRectangle(b, 0, back.Height, back.Width, Math.Max(0, ClientSize.Height - back.Height)); }
  }
  protected override void OnPaintBackground(PaintEventArgs e) { }
  protected override void OnClientSizeChanged(EventArgs e) { base.OnClientSizeChanged(e); if (Id != 0 && WindowState != FormWindowState.Minimized && ClientSize.Width > 0) Tell(1, ClientSize.Width, ClientSize.Height, 0, ""); }
  protected override void OnFormClosing(FormClosingEventArgs e) { if (!Done && e.CloseReason != CloseReason.WindowsShutDown && e.CloseReason != CloseReason.ApplicationExitCall) { e.Cancel = true; Tell(2, 0, 0, 0, ""); } base.OnFormClosing(e); }
  protected override void OnActivated(EventArgs e) { base.OnActivated(e); Tell(9, 1, 0, 0, ""); }
  protected override void OnDeactivate(EventArgs e) { base.OnDeactivate(e); Tell(9, 0, 0, 0, ""); }
  static int Button(MouseEventArgs e) { return e.Button == MouseButtons.Left ? 1 : e.Button == MouseButtons.Middle ? 2 : e.Button == MouseButtons.Right ? 3 : 0; }
  protected override void OnMouseMove(MouseEventArgs e) { base.OnMouseMove(e); Tell(3, e.X, e.Y, 0, ""); }
  protected override void OnMouseLeave(EventArgs e) { base.OnMouseLeave(e); Tell(10, 0, 0, 0, ""); }
  protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); if (Button(e) > 0) Tell(4, Button(e), e.X, e.Y, ""); }
  protected override void OnMouseUp(MouseEventArgs e) { base.OnMouseUp(e); if (Button(e) > 0) Tell(5, Button(e), e.X, e.Y, ""); }
  protected override void OnMouseWheel(MouseEventArgs e) { base.OnMouseWheel(e); Tell(6, 0, -e.Delta, 0, ""); }
  protected override bool IsInputKey(Keys k) { return true; }
  static int Code(Keys k) {
    if (k >= Keys.A && k <= Keys.Z) return 'a' + (k - Keys.A);
    if (k >= Keys.D0 && k <= Keys.D9) return '0' + (k - Keys.D0);
    if (k >= Keys.NumPad0 && k <= Keys.NumPad9) return '0' + (k - Keys.NumPad0);
    if (k >= Keys.F1 && k <= Keys.F12) return 2000101 + (k - Keys.F1);
    switch (k) {
      case Keys.Back: return 8; case Keys.Tab: return 9; case Keys.Return: return 13; case Keys.Escape: return 27; case Keys.Space: return 32; case Keys.Delete: return 127;
      case Keys.Left: return 2000001; case Keys.Right: return 2000002; case Keys.Up: return 2000003; case Keys.Down: return 2000004; case Keys.Home: return 2000005; case Keys.End: return 2000006;
      case Keys.PageUp: return 2000007; case Keys.PageDown: return 2000008; case Keys.Insert: return 2000009;
      case Keys.Oemplus: case Keys.Add: return '+'; case Keys.OemMinus: case Keys.Subtract: return '-'; case Keys.Multiply: return '*'; case Keys.Divide: return '/'; case Keys.Oemcomma: return ','; case Keys.OemPeriod: case Keys.Decimal: return '.';
    }
    return 0;
  }
  protected override bool ProcessCmdKey(ref Message m, Keys k) { return false; }
  protected override void OnKeyDown(KeyEventArgs e) { base.OnKeyDown(e); int c = Code(e.KeyCode); if (c != 0) Tell(7, c, 0, 0, ""); if (e.KeyCode == Keys.F10 || (e.Alt && e.KeyCode != Keys.F4 && e.KeyCode != Keys.Space)) e.Handled = true; }
  protected override void OnKeyPress(KeyPressEventArgs e) {
    base.OnKeyPress(e); char c = e.KeyChar;
    if (char.IsHighSurrogate(c)) { high = c; return; }
    if (c < 32 || c == 127) return;
    var t = char.IsLowSurrogate(c) ? new string(new[] { high, c }) : c.ToString();
    if (!Done) SdevHost.Say(8, Held() & 1, Id, 0, 0, 0, t);
  }
  public void Full(bool on) {
    if (on == full) return; full = on;
    if (on) { was = WindowState; WindowState = FormWindowState.Normal; before = Bounds; FormBorderStyle = FormBorderStyle.None; Bounds = Screen.FromControl(this).Bounds; }
    else { FormBorderStyle = FormBorderStyle.Sizable; Bounds = before; WindowState = was; }
  }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x02E0) { // moved to a screen with other pixels
      var r = (int[])new int[4]; Marshal.Copy(m.LParam, r, 0, 4); Bounds = Rectangle.FromLTRB(r[0], r[1], r[2], r[3]);
      Tell(14, (int)(m.WParam.ToInt64() & 0xFFFF) * 100 / 96, 0, 0, ""); m.Result = IntPtr.Zero; return;
    }
    if (m.Msg == 0x020E) { Tell(6, (short)((m.WParam.ToInt64() >> 16) & 0xFFFF), 0, 0, ""); m.Result = new IntPtr(1); return; }
    if (m.Msg == 0x003D) { // a reader for the blind. .NET would answer the newer question (-25) with a tree of its own
      if (!told) { told = true; Tell(17, 0, 0, 0, ""); }
      if ((int)m.LParam.ToInt64() == -25) { m.Result = IntPtr.Zero; return; }
    }
    base.WndProc(ref m);
  }

  // for readers for the blind
  public List<SdevThing> Roots = new List<SdevThing>(); public SdevThing Focus_;
  protected override AccessibleObject CreateAccessibilityInstance() { return new SdevRoot(this); }
  static readonly AccessibleRole[] Kinds = { AccessibleRole.Grouping, AccessibleRole.StaticText, AccessibleRole.PushButton, AccessibleRole.CheckButton, AccessibleRole.RadioButton, AccessibleRole.Text, AccessibleRole.Slider, AccessibleRole.ComboBox, AccessibleRole.PageTab, AccessibleRole.ProgressBar, AccessibleRole.Graphic, AccessibleRole.Dialog, AccessibleRole.MenuItem, AccessibleRole.Link, AccessibleRole.List, AccessibleRole.Alert };
  public void Things(string all) {
    var top = new List<SdevThing>(); var path = new List<SdevThing>(); SdevThing focus = null;
    foreach (var line in all.Split('\n')) {
      var p = line.Split('\t'); if (p.Length < 10) continue;
      var t = new SdevThing { Owner = this, Id = int.Parse(p[0]), What = Kinds[int.Parse(p[2])], Place = new Rectangle(int.Parse(p[3]), int.Parse(p[4]), int.Parse(p[5]), int.Parse(p[6])), Flags = int.Parse(p[7]), Label = p[8], Worth = p[9] };
      int depth = Math.Min(int.Parse(p[1]), path.Count); path.RemoveRange(depth, path.Count - depth);
      if (depth == 0) top.Add(t); else { t.Above = path[depth - 1]; path[depth - 1].Inside.Add(t); }
      path.Add(t); if ((t.Flags & 1) != 0) focus = t;
    }
    bool moved = focus != null && (Focus_ == null || Focus_.Id != focus.Id); Roots = top; Focus_ = focus;
    if (moved) { var f = Flat(); int i = f.IndexOf(focus); if (i >= 0) AccessibilityNotifyClients(AccessibleEvents.Focus, i); }
  }
  public List<SdevThing> Flat() { var l = new List<SdevThing>(); Action<List<SdevThing>> go = null; go = (x) => { foreach (var t in x) { l.Add(t); go(t.Inside); } }; go(Roots); return l; }
}
public class SdevRoot : Control.ControlAccessibleObject {
  readonly SdevView v; public SdevRoot(SdevView o) : base(o) { v = o; }
  public override int GetChildCount() { return v.Roots.Count; }
  public override AccessibleObject GetChild(int i) { return i >= 0 && i < v.Roots.Count ? v.Roots[i] : null; }
  public override AccessibleObject GetFocused() { return v.Focus_ ?? (AccessibleObject)this; }
  public override AccessibleObject HitTest(int x, int y) { var p = v.PointToClient(new Point(x, y)); SdevThing best = null; foreach (var t in v.Flat()) { var r = t.Place; if (r.Contains(p)) best = t; } return best ?? (AccessibleObject)this; }
}
public class SdevThing : AccessibleObject {
  public SdevView Owner; public int Id, Flags; public AccessibleRole What; public string Label, Worth; public Rectangle Place; public SdevThing Above; public List<SdevThing> Inside = new List<SdevThing>();
  public override string Name { get { return Label; } set { } }
  public override string Value { get { return Worth.Length > 0 ? Worth : null; } set { } }
  public override AccessibleRole Role { get { return What; } }
  public override AccessibleObject Parent { get { return Above ?? Owner.AccessibilityObject; } }
  public override Rectangle Bounds { get { return Owner.IsDisposed ? Rectangle.Empty : Owner.RectangleToScreen(Place); } }
  // 1 has the keyboard, 2 can have it, 4 is on, 8 cannot be used, 16 can be pressed
  public override AccessibleStates State { get { return ((Flags & 1) != 0 ? AccessibleStates.Focused : 0) | ((Flags & 2) != 0 ? AccessibleStates.Focusable : 0) | ((Flags & 4) != 0 ? AccessibleStates.Checked : 0) | ((Flags & 8) != 0 ? AccessibleStates.Unavailable : 0); } }
  public override string DefaultAction { get { return (Flags & 16) != 0 ? "Press" : null; } }
  public override void DoDefaultAction() { if ((Flags & 16) != 0) SdevHost.Say(16, 0, Owner.Id, Id, 0, 0, ""); }
  public override int GetChildCount() { return Inside.Count; }
  public override AccessibleObject GetChild(int i) { return i >= 0 && i < Inside.Count ? Inside[i] : null; }
}
`;
// Reads the program above from its input first: a command line would be too short for it.
const START = "$i=[Console]::OpenStandardInput();function Read-Part($n){$b=New-Object byte[] $n;$k=0;while($k -lt $n){$g=$i.Read($b,$k,$n-$k);if($g -le 0){exit};$k+=$g};,$b};"
  + "$n=[BitConverter]::ToInt32((Read-Part 4),0);$s=[Text.Encoding]::UTF8.GetString((Read-Part $n));Add-Type -IgnoreWarnings -TypeDefinition $s -ReferencedAssemblies System.Windows.Forms,System.Drawing,Accessibility;[SdevHost]::Go($i)";
export const WINDOW_HELPER = { program: PROGRAM, args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', START] };
