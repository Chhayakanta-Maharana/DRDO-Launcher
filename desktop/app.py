import os
import sys
import ctypes
import webbrowser
import traceback

try:
    import winreg
except ImportError:
    winreg = None

# Configure WebView2 and proxy settings before any other imports
os.environ["WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"] = "--no-proxy-server"
os.environ["no_proxy"] = "localhost,127.0.0.1"

def is_webview2_installed():
    if winreg is None:
        return True
    keys = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"),
        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"),
        (winreg.HKEY_CURRENT_USER, r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"),
    ]
    for hive, path in keys:
        try:
            with winreg.OpenKey(hive, path, 0, winreg.KEY_READ) as key:
                val, _ = winreg.QueryValueEx(key, "pv")
                if val and val != "0.0.0.0":
                    return True
        except OSError:
            continue
    return False

def check_webview2_requirements():
    if os.name == 'nt':
        if not is_webview2_installed():
            msg = (
                "Microsoft Edge WebView2 Runtime is required to run the UASS Ground Station dashboard, "
                "but it was not found on this system.\n\n"
                "Would you like to open the official download page to install it now?"
            )
            title = "WebView2 Runtime Required"
            res = ctypes.windll.user32.MessageBoxW(0, msg, title, 0x4 | 0x30 | 0x40000)
            if res == 6: # IDYES
                webbrowser.open("https://developer.microsoft.com/en-us/microsoft-edge/webview2/#download-section")
            sys.exit(1)

def setup_webview2_user_data_folder():
    local_appdata = os.environ.get("LOCALAPPDATA")
    if not local_appdata:
        return
    base_folder = os.path.join(local_appdata, "DRDO_UASS_WebView2")
    chosen_folder = base_folder
    for i in range(10):
        folder = base_folder if i == 0 else f"{base_folder}_{i}"
        lock_file = os.path.join(folder, "EBWebView", "lockfile")
        if not os.path.exists(lock_file):
            chosen_folder = folder
            break
        try:
            with open(lock_file, "r+"):
                pass
            chosen_folder = folder
            break
        except OSError:
            continue
    os.environ["WEBVIEW2_USER_DATA_FOLDER"] = chosen_folder

# Run safety checks
check_webview2_requirements()
setup_webview2_user_data_folder()


import subprocess
import time
import socket
import urllib.request
import urllib.error
import webview
import shutil

# Determine if running in a bundle or from source
if getattr(sys, 'frozen', False):
    # PyInstaller bundle directory
    base_dir = sys._MEIPASS
    exe_dir = os.environ.get("DRDO_WORKSPACE_DIR", os.path.dirname(sys.executable))
    is_frozen = True
else:
    # Development mode
    base_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    exe_dir = base_dir
    is_frozen = False
def is_port_in_use(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        return s.connect_ex(('127.0.0.1', port)) == 0
def find_free_port(start_port=5000):
    port = start_port
    while is_port_in_use(port):
        port += 1
    return port

def copy_default_config(dest_dir):
    """Copies default uass_config.json to the executable directory if it doesn't exist."""
    dest_path = os.path.join(dest_dir, "uass_config.json")
    if not os.path.exists(dest_path):
        # Look for default config in bundled resource or development directory
        src_path = os.path.join(base_dir, "backend", "uass_config.json")
        if os.path.exists(src_path):
            try:
                shutil.copy2(src_path, dest_path)
                print(f"Initialized default configuration at {dest_path}")
            except Exception as e:
                print(f"Error copying default config: {e}")
        else:
            # Fallback inline config if file not found
            fallback_config = """{
  "syncHeader": "AA55",
  "checksumType": "checksum8",
  "byteOrder": "little",
  "parameters": [
    {
      "name": "Time_Inst",
      "dataType": "uint32",
      "unit": "s",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    },
    {
      "name": "Direction",
      "dataType": "uint16",
      "unit": "deg",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    },
    {
      "name": "Speed",
      "dataType": "float32",
      "unit": "m/s",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    },
    {
      "name": "Dry_Bulb_Temp",
      "dataType": "float32",
      "unit": "°C",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    },
    {
      "name": "Wet_Bulb_Temp",
      "dataType": "float32",
      "unit": "°C",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    },
    {
      "name": "Relative_Humidity",
      "dataType": "float32",
      "unit": "%",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    },
    {
      "name": "Pressure_IMU",
      "dataType": "float32",
      "unit": "hPa",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    },
    {
      "name": "Pressure_hPa",
      "dataType": "float32",
      "unit": "hPa",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    },
    {
      "name": "Solar_Radiation",
      "dataType": "float32",
      "unit": "W/m²",
      "scale": 1,
      "offset": 0,
      "mode": "both"
    }
  ],
  "connection": {
    "type": "simulator",
    "serialPort": "COM3",
    "serialBaud": 9600,
    "networkHost": "0.0.0.0",
    "networkPort": 8080,
    "filePath": "telemetry_input.bin"
  }
}"""
            try:
                with open(dest_path, "w", encoding="utf-8") as f:
                    f.write(fallback_config)
                print(f"Created fallback configuration at {dest_path}")
            except Exception as e:
                print(f"Error creating fallback config: {e}")

class DesktopApp:
    def __init__(self):
        self.backend_process = None
        self.port = 5000
        self.url = ""

    def start_backend(self):
        # Clean up any stale backend processes first to ensure port 5000 is free
        if os.name == 'nt':
            try:
                subprocess.run(["taskkill", "/f", "/im", "telemetry-backend.exe"], 
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            except Exception:
                pass

        # 1. Bind statically to port 5000
        self.port = 5000
        self.url = f"http://127.0.0.1:{self.port}"
        
        # 2. Make sure configuration is present in the working directory
        copy_default_config(exe_dir)
        config_path = os.path.join(exe_dir, "uass_config.json")
        
        # 3. Locate backend binary
        backend_name = "telemetry-backend.exe"
        if is_frozen:
            backend_exe = os.path.join(base_dir, "backend", backend_name)
            static_dir = os.path.join(base_dir, "frontend", "out")
        else:
            backend_exe = os.path.join(base_dir, "backend", backend_name)
            static_dir = os.path.join(base_dir, "frontend", "out")

        if not os.path.exists(backend_exe):
            # Try running without .exe extension in case of development on non-Windows
            if not is_frozen:
                alternative_exe = os.path.join(base_dir, "backend", "telemetry-backend")
                if os.path.exists(alternative_exe):
                    backend_exe = alternative_exe
                else:
                    raise FileNotFoundError(f"Backend binary not found at {backend_exe}")
            else:
                raise FileNotFoundError(f"Bundled backend binary not found at {backend_exe}")

        print(f"Starting backend from {backend_exe}...")
        print(f"Serving static frontend files from: {static_dir}")
        print(f"Using config: {config_path}")
        print(f"Logs directory: {os.path.join(exe_dir, 'logs')}")

        # Start backend subprocess
        # We run it with the Cwd set to the user executable directory so configuration files and CSV logs are persisted there
        cmd = [
            backend_exe,
            "-port", str(self.port),
            "-config", config_path,
            "-static-dir", static_dir
        ]

        # Use startupinfo to hide console window of Go subprocess on Windows
        startupinfo = None
        if os.name == 'nt':
            startupinfo = subprocess.STARTUPINFO()
            startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
            startupinfo.wShowWindow = subprocess.SW_HIDE

        # Redirect backend output to log files
        log_dir = os.path.join(exe_dir, "logs")
        os.makedirs(log_dir, exist_ok=True)
        self.stdout_file = open(os.path.join(log_dir, "backend_stdout.log"), "a", encoding="utf-8")
        self.stderr_file = open(os.path.join(log_dir, "backend_stderr.log"), "a", encoding="utf-8")

        try:
            self.backend_process = subprocess.Popen(
                cmd,
                cwd=exe_dir,
                startupinfo=startupinfo,
                stdout=self.stdout_file,
                stderr=self.stderr_file,
                text=True
            )
        except Exception as e:
            err_msg = f"Failed to spawn backend process:\n{e}"
            if os.name == 'nt':
                ctypes.windll.user32.MessageBoxW(0, err_msg, "Backend Spawn Failure", 0x10)
            print(err_msg)
            self.close_log_files()
            sys.exit(1)

        # Wait for the backend to start and be responsive
        retries = 30
        backend_ready = False
        while retries > 0:
            if self.backend_process.poll() is not None:
                # Process terminated prematurely
                self.close_log_files()
                
                # Try to read stderr log for troubleshooting
                stderr_path = os.path.join(log_dir, "backend_stderr.log")
                details = ""
                if os.path.exists(stderr_path):
                    try:
                        with open(stderr_path, "r", encoding="utf-8") as f:
                            details = "".join(f.readlines()[-10:])
                    except Exception:
                        pass
                
                err_msg = f"Backend process terminated prematurely with exit code: {self.backend_process.returncode}"
                if details:
                    err_msg += f"\n\nBackend logs:\n{details}"
                
                if os.name == 'nt':
                    ctypes.windll.user32.MessageBoxW(0, err_msg, "Backend Process Terminated", 0x10)
                print(err_msg)
                sys.exit(1)

            try:
                # Try to hit the status endpoint
                with urllib.request.urlopen(f"{self.url}/api/status", timeout=0.5) as response:
                    if response.status == 200:
                        backend_ready = True
                        break
            except Exception:
                pass
            
            time.sleep(0.2)
            retries -= 1

        if not backend_ready:
            # Try to read stderr log for troubleshooting
            stderr_path = os.path.join(log_dir, "backend_stderr.log")
            details = ""
            if os.path.exists(stderr_path):
                try:
                    with open(stderr_path, "r", encoding="utf-8") as f:
                        details = "".join(f.readlines()[-10:])
                except Exception:
                    pass
            
            err_msg = "Timeout waiting for backend server to become responsive."
            if details:
                err_msg += f"\n\nBackend logs:\n{details}"
            
            if os.name == 'nt':
                ctypes.windll.user32.MessageBoxW(0, err_msg, "Backend Startup Timeout", 0x10)
            print(err_msg)
            self.stop_backend()
            sys.exit(1)

        print(f"Backend is running and responsive at {self.url}")

    def close_log_files(self):
        if hasattr(self, 'stdout_file') and self.stdout_file:
            try:
                self.stdout_file.close()
            except Exception:
                pass
            self.stdout_file = None
        if hasattr(self, 'stderr_file') and self.stderr_file:
            try:
                self.stderr_file.close()
            except Exception:
                pass
            self.stderr_file = None

    def stop_backend(self):
        if self.backend_process:
            print("Terminating backend process...")
            self.backend_process.terminate()
            try:
                self.backend_process.wait(timeout=2)
            except subprocess.TimeoutExpired:
                print("Force killing backend process...")
                self.backend_process.kill()
            self.backend_process = None
        self.close_log_files()

def main():
    app = DesktopApp()
    
    try:
        app.start_backend()
        
        # Start PyWebView
        # We set width=1280, height=800, and make it resizable
        window = webview.create_window(
            title='DRDO UASS Ground Station Terminal',
            url=app.url,
            width=1280,
            height=820,
            min_size=(1024, 768),
            resizable=True
        )
        
        # When window is closed, stop backend
        webview.start()
        
    except KeyboardInterrupt:
        pass
    except Exception as e:
        log_dir = os.path.join(exe_dir, "logs")
        os.makedirs(log_dir, exist_ok=True)
        err_log_path = os.path.join(log_dir, "desktop_error.log")
        try:
            with open(err_log_path, "a", encoding="utf-8") as f:
                f.write(f"\n--- Application Crash Log: {time.strftime('%Y-%m-%d %H:%M:%S')} ---\n")
                traceback.print_exc(file=f)
        except Exception:
            pass
        
        tb_str = traceback.format_exc()
        msg = f"An unexpected error occurred while running UASS Ground Station:\n\n{e}\n\nSee logs/desktop_error.log for details.\n\nTraceback:\n{tb_str}"
        if os.name == 'nt':
            ctypes.windll.user32.MessageBoxW(0, msg, "UASS Ground Station Crash", 0x10)
        print(msg)
        sys.exit(1)
    finally:
        app.stop_backend()

if __name__ == "__main__":
    main()
