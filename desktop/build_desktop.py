import os
import sys
import subprocess
import shutil

# Define paths relative to this script
desktop_dir = os.path.dirname(os.path.abspath(__file__))
project_dir = os.path.dirname(desktop_dir)
frontend_dir = os.path.join(project_dir, "frontend")
backend_dir = os.path.join(project_dir, "backend")

def run_command(cmd, cwd, description):
    print(f"\n>>> Running: {description}...")
    print(f"Command: {' '.join(cmd)} in {cwd}")
    
    # Use shell=True on Windows for npm/node commands
    is_win = sys.platform == "win32"
    
    result = subprocess.run(cmd, cwd=cwd, shell=is_win, text=True)
    if result.returncode != 0:
        print(f"Error: {description} failed with exit code {result.returncode}")
        sys.exit(1)
    print(f"Success: {description} completed.")

def main():
    print("==================================================")
    # 1. Install frontend dependencies and build static frontend
    print("--- 1. Building Frontend (Next.js Static Export) ---")
    # Verify node_modules
    if not os.path.exists(os.path.join(frontend_dir, "node_modules")):
        run_command(["npm", "install"], frontend_dir, "Installing npm packages")
    
    # Build Next.js
    run_command(["npm", "run", "build"], frontend_dir, "Building static frontend export")
    
    # Verify static output
    out_dir = os.path.join(frontend_dir, "out")
    if not os.path.exists(out_dir) or not os.path.exists(os.path.join(out_dir, "index.html")):
        print(f"Error: Next.js static build did not output index.html to {out_dir}")
        sys.exit(1)
    print(f"Frontend static files successfully exported to {out_dir}")

    # 2. Compile Go backend
    print("\n--- 2. Compiling Go Backend ---")
    backend_exe = os.path.join(backend_dir, "telemetry-backend.exe")
    # Build command
    run_command(["go", "build", "-o", "telemetry-backend.exe", "."], backend_dir, "Compiling Go backend executable")
    
    # Verify backend output
    if not os.path.exists(backend_exe):
        print(f"Error: Go backend compilation did not produce {backend_exe}")
        sys.exit(1)
    print(f"Go backend compiled successfully: {backend_exe}")

    # 3. Check/Install Python dependencies (pywebview, pyinstaller)
    print("\n--- 3. Checking Python Dependencies ---")
    # We will try to install them via pip / uv
    # Check if uv is available, as it is much faster
    use_uv = shutil.which("uv") is not None
    install_tool = ["uv", "pip", "install", "--system"] if use_uv else [sys.executable, "-m", "pip", "install"]
    
    run_command(install_tool + ["pywebview", "pyinstaller"], project_dir, "Installing pywebview and pyinstaller")

    # 4. Package Application using PyInstaller
    print("\n--- 4. Packaging Standalone Executable using PyInstaller ---")
    
    # Clean old build/dist files
    dist_dir = os.path.join(project_dir, "dist")
    build_dir = os.path.join(project_dir, "build")
    spec_file = os.path.join(project_dir, "UASS_Ground_Station.spec")
    
    for path in [dist_dir, build_dir, spec_file]:
        if os.path.exists(path):
            if os.path.isdir(path):
                shutil.rmtree(path)
            else:
                os.remove(path)
                
    pyinstaller_cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--clean",
        "--onefile",
        "--noconsole",
        "--name", "UASS_Ground_Station",
        # Add backend executable
        "--add-data", f"{os.path.join(backend_dir, 'telemetry-backend.exe')}{os.pathsep}backend",
        # Add default uass configuration
        "--add-data", f"{os.path.join(backend_dir, 'uass_config.json')}{os.pathsep}backend",
        # Add frontend static build folder
        "--add-data", f"{os.path.join(frontend_dir, 'out')}{os.pathsep}frontend/out",
        # Target Python script
        os.path.join(desktop_dir, "app.py")
    ]
    
    run_command(pyinstaller_cmd, project_dir, "Packaging with PyInstaller")
    
    # Output executable location
    final_exe = os.path.join(dist_dir, "UASS_Ground_Station.exe")
    if os.path.exists(final_exe):
        print("\n==================================================")
        print("BUILD COMPLETED SUCCESSFULLY!")
        print(f"Standalone executable is available at: {final_exe}")
        print("You can distribute this .exe file to be run offline on other laptops/desktops.")
        print("It will automatically create 'uass_config.json' and 'logs/' folder in the directory it is run.")
        print("==================================================")
    else:
        print(f"Error: Final executable not found at {final_exe}")
        sys.exit(1)

if __name__ == "__main__":
    main()
