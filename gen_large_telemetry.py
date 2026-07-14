import math
import time
import os

def main():
    outfile = "large_telemetry.txt"
    print(f"Generating 10,000-line CSV flight sounding file: {outfile}...")
    
    t_start = int(time.time()) - 20000
    
    headers = [
        "Time_Inst",
        "Direction",
        "Speed",
        "Dry_Bulb_Temp",
        "Wet_Bulb_Temp",
        "Relative_Humidity",
        "Pressure_IMU",
        "Pressure_hPa",
        "Solar_Radiation"
    ]
    
    lines = [",".join(headers)]
    altitude = 0.0
    
    for step in range(10000):
        t = t_start + step
        
        # 1. Simulate Altitude profile
        if step <= 7000:
            # Ascent at ~5 m/s
            altitude = step * 5.0 + 10.0 * math.sin(step / 100.0)
        else:
            # Descent
            time_since_burst = step - 7000
            descent_speed = 35.0 * math.exp(-time_since_burst / 1500.0) + 4.5
            altitude = max(100.0, altitude - descent_speed)
            
        # 2. Atmospheric Pressure
        pressure = 1013.25 * math.exp(-altitude / 7400.0)
        
        # 3. Dry Bulb Temperature profile
        if altitude < 11000:
            dry_temp = 28.5 - (altitude * 0.0065)
        elif altitude < 20000:
            dry_temp = -43.0
        elif altitude < 32000:
            dry_temp = -43.0 + (altitude - 20000) * 0.0012
            dry_temp = min(-10.0, dry_temp)
        else:
            dry_temp = -10.0
            
        # Temperature noise
        dry_temp += 0.15 * math.sin(step / 5.0)

        # 4. Wet Bulb Temperature and Relative Humidity
        if altitude < 3000:
            rh = 75.0 - (altitude * 0.005) + 5.0 * math.sin(step / 30.0)
        elif altitude < 10000:
            rh = 60.0 - ((altitude - 3000) * 0.007)
        else:
            rh = 5.0 + 2.0 * math.sin(step / 200.0)
            
        rh = max(3.0, min(95.0, rh))
        dew_point_dep = (100.0 - rh) / 5.0
        wet_temp = dry_temp - (dew_point_dep * 0.4)
        
        # 5. Wind Speed & Direction
        if 9000 < altitude < 15000:
            speed = 8.0 + 25.0 * math.sin(math.pi * (altitude - 9000) / 6000.0)
        else:
            speed = 3.5 + 4.0 * math.exp(-altitude / 12000.0)
        
        speed += 1.2 * math.cos(step / 8.0)
        speed = max(0.5, speed)
        
        direction = int(90.0 + 130.0 * math.sin(altitude / 5000.0) + (step % 5) - 2) % 360
        
        # 6. Solar Radiation
        if step < 5000:
            solar = 450.0 + (altitude * 0.015) + 10.0 * math.cos(step / 10.0)
        else:
            solar = max(0.0, 450.0 * math.exp(-(step - 5000) / 1000.0))
            

        # Construct CSV row matching headers order
        row = [
            f"{int(t)}",
            f"{int(direction)}",
            f"{speed:.2f}",
            f"{dry_temp:.2f}",
            f"{wet_temp:.2f}",
            f"{rh:.1f}",
            f"{pressure + 0.15:.2f}",
            f"{pressure:.2f}",
            f"{solar:.1f}"
        ]
        
        lines.append(",".join(row))
        
    with open(outfile, "w") as f:
        f.write("\n".join(lines) + "\n")
    print(f"[+] Successfully generated 10,000 CSV telemetry lines in {os.path.abspath(outfile)}!")

if __name__ == "__main__":
    main()
