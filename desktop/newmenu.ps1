# Installs out/TexPaper-Setup.exe, makes a paper with the New menu of Windows itself, and removes the app again. For the machines of GitHub only.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'This would replace and remove the TexPaper of this computer.' }
Start-Process "$PSScriptRoot\out\TexPaper-Setup.exe" -ArgumentList '/S' -Wait
$key = 'HKCU:\Software\Classes\.texpaper'
$from = (Get-ItemProperty "$key\ShellNew").FileName
"Registered: $((Get-ItemProperty $key).'(default)') from $from"
if (-not (Test-Path $from)) { throw "There is no file $from" }

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
[ComImport, Guid("000214E8-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellExtInit { void Initialize(IntPtr folder, IntPtr data, IntPtr key); }
[ComImport, Guid("000214F4-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IContextMenu2 {
  [PreserveSig] int QueryContextMenu(IntPtr menu, uint at, uint first, uint last, uint flags);
  void InvokeCommand(ref Invoke i);
  [PreserveSig] int GetCommandString(UIntPtr id, uint type, IntPtr r, IntPtr name, uint max);
  void HandleMenuMsg(uint msg, IntPtr w, IntPtr l);
}
[StructLayout(LayoutKind.Sequential)]
struct Invoke { public int size, mask; public IntPtr hwnd, verb, args, dir; public int show, hot; public IntPtr icon; }
public static class NewMenu {
  [DllImport("user32")] static extern IntPtr CreatePopupMenu();
  [DllImport("user32")] static extern IntPtr GetSubMenu(IntPtr m, int i);
  [DllImport("user32")] static extern int GetMenuItemCount(IntPtr m);
  [DllImport("user32")] static extern uint GetMenuItemID(IntPtr m, int i);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetMenuString(IntPtr m, uint i, StringBuilder s, int max, uint flags);
  [DllImport("shell32", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHParseDisplayName(string n, IntPtr c, out IntPtr pidl, uint a, IntPtr b);
  /// The names in the menu; the one that is called `pick` is chosen.
  public static string[] Use(string folder, string pick) {
    IntPtr pidl; SHParseDisplayName(folder, IntPtr.Zero, out pidl, 0, IntPtr.Zero);
    object o = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("D969A300-E7FF-11d0-A93B-00A0C90F2719")));
    ((IShellExtInit)o).Initialize(pidl, IntPtr.Zero, IntPtr.Zero);
    var c = (IContextMenu2)o; var top = CreatePopupMenu();
    c.QueryContextMenu(top, 0, 1, 0x7fff, 0);
    var sub = GetSubMenu(top, 0); c.HandleMenuMsg(0x117, sub, IntPtr.Zero);
    var all = new List<string>();
    for (int i = 0; i < GetMenuItemCount(sub); i++) {
      var s = new StringBuilder(260); GetMenuString(sub, (uint)i, s, 260, 0x400);
      var t = s.ToString().Replace("&", ""); all.Add(t);
      if (t != pick) continue;
      var v = new Invoke(); v.size = Marshal.SizeOf(v); v.verb = (IntPtr)(GetMenuItemID(sub, i) - 1); v.show = 1;
      c.InvokeCommand(ref v);
    }
    return all.ToArray();
  }
}
'@
$dir = Join-Path $env:RUNNER_TEMP 'new menu'
New-Item -ItemType Directory $dir | Out-Null
"In the menu: $([NewMenu]::Use($dir, 'TexPaper paper') -join ' | ')"
for ($i = 0; $i -lt 50 -and -not (Get-ChildItem $dir); $i++) { Start-Sleep -Milliseconds 200 }
$made = @(Get-ChildItem $dir)
"Made: $($made.Name)"
if ($made.Count -ne 1 -or $made[0].Extension -ne '.texpaper') { throw 'The menu made no paper' }
if ((Get-FileHash $made[0].FullName).Hash -ne (Get-FileHash $from).Hash) { throw 'It is not the empty paper' }

Start-Process (Split-Path $from | Split-Path | Join-Path -ChildPath 'Uninstall TexPaper.exe') -ArgumentList '/S' -Wait
for ($i = 0; $i -lt 150 -and (Test-Path $key); $i++) { Start-Sleep -Milliseconds 200 }
if (Test-Path "$key\ShellNew") { throw 'The entry is still there without the app' }
'Gone again after uninstalling'
