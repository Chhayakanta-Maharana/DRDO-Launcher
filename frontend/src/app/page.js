"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Radio, Database, Activity, FileText, Sliders, Settings,
  Play, Square, Plus, Trash2, ChevronUp, ChevronDown,
  SlidersHorizontal, RefreshCw, Terminal, CheckCircle, AlertTriangle, Info,
  Clock, Compass, Wind, Thermometer, Droplets, Percent, Gauge, Sun, CloudRain, Navigation,
  LayoutDashboard, History, BarChart2, Download, Cpu, HardDrive, Shield, HelpCircle, LogOut
} from "lucide-react";
import "./telemetry.css";

// 9 Beautiful harmonized color tokens matching globals.css
const CHART_COLORS = [
  { hex: "#06b6d4", rgb: "6, 182, 212" }, // Cyan
  { hex: "#f97316", rgb: "249, 115, 22" }, // Orange
  { hex: "#10b981", rgb: "16, 185, 129" }, // Green
  { hex: "#3b82f6", rgb: "59, 130, 246" }, // Blue
  { hex: "#8b5cf6", rgb: "139, 92, 246" }, // Purple
  { hex: "#fbbf24", rgb: "251, 191, 36" }, // Amber
  { hex: "#ec4899", rgb: "236, 72, 153" }, // Pink
  { hex: "#14b8a6", rgb: "20, 184, 166" }, // Teal
  { hex: "#f43f5e", rgb: "244, 63, 94" }   // Rose
];

// High-tech Radar Sweep widget showing balloon coordinates drift
function RadarWidget({ latestPacket, size = 500 }) {
  const canvasRef = useRef(null);
  const pointsRef = useRef([]);
  const positionRef = useRef({ x: size / 2, y: size / 2 });
  const displacementRef = useRef({ x: 0, y: 0 });

  // Update positionRef and clean cache if size changes
  useEffect(() => {
    positionRef.current = { x: size / 2, y: size / 2 };
    displacementRef.current = { x: 0, y: 0 };
    pointsRef.current = [];
  }, [size]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animationId;
    let angle = 0;

    const center = size / 2;
    const maxRadius = center - 25; // padding for direction text

    const draw = () => {
      ctx.clearRect(0, 0, size, size);

      // Draw background sweep circles (concentric rings)
      ctx.strokeStyle = "rgba(6, 182, 212, 0.12)";
      ctx.lineWidth = 1;

      // Draw concentric rings
      ctx.beginPath(); ctx.arc(center, center, maxRadius, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(center, center, maxRadius * 0.66, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(center, center, maxRadius * 0.33, 0, Math.PI * 2); ctx.stroke();

      // Draw axis lines
      ctx.beginPath(); ctx.moveTo(center, center - maxRadius - 10); ctx.lineTo(center, center + maxRadius + 10); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(center - maxRadius - 10, center); ctx.lineTo(center + maxRadius + 10, center); ctx.stroke();

      // Draw cardinal direction letters (N, E, S, W)
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 14px 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("N", center, center - maxRadius - 15);
      ctx.fillText("S", center, center + maxRadius + 15);
      ctx.fillText("E", center + maxRadius + 15, center);
      ctx.fillText("W", center - maxRadius - 15, center);

      // Draw degree ticks and labels around the circle (30-degree increments)
      ctx.strokeStyle = "rgba(6, 182, 212, 0.25)";
      ctx.font = "10px 'Inter', sans-serif";
      ctx.fillStyle = "rgba(6, 182, 212, 0.65)";
      
      for (let deg = 30; deg < 360; deg += 30) {
        if (deg % 90 === 0) continue; // skip cardinal directions
        const angleRad = (deg - 90) * Math.PI / 180;
        
        // Tick mark
        const x1 = center + Math.cos(angleRad) * (maxRadius - 6);
        const y1 = center + Math.sin(angleRad) * (maxRadius - 6);
        const x2 = center + Math.cos(angleRad) * maxRadius;
        const y2 = center + Math.sin(angleRad) * maxRadius;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // Degree label
        const xText = center + Math.cos(angleRad) * (maxRadius - 18);
        const yText = center + Math.sin(angleRad) * (maxRadius - 18);
        ctx.fillText(deg + "°", xText, yText);
      }

      // Draw rotating radar sweep line
      ctx.strokeStyle = "rgba(6, 182, 212, 0.2)";
      ctx.beginPath();
      ctx.moveTo(center, center);
      ctx.lineTo(center + Math.cos(angle) * maxRadius, center + Math.sin(angle) * maxRadius);
      ctx.stroke();

      // Accumulate tracking points if live data is flowing
      if (latestPacket && latestPacket.isValid) {
        const speed = findParamValue(latestPacket.values, ["Speed", "WindSpeed", "ws", "vel"]) || 0;
        const dir = findParamValue(latestPacket.values, ["Direction", "WindDir", "wd", "dir"]) || 0;

        // Accumulate drift step based on wind speed and direction
        const rad = (dir - 90) * Math.PI / 180;
        displacementRef.current.x += Math.cos(rad) * speed;
        displacementRef.current.y += Math.sin(rad) * speed;

        // Max radius represents a displacement of 500 meters
        const maxDisplacementMeters = 500;
        const scaleFactor = maxRadius / maxDisplacementMeters;

        positionRef.current.x = center + displacementRef.current.x * scaleFactor;
        positionRef.current.y = center + displacementRef.current.y * scaleFactor;

        // Wrap/bound position to remain on radar screen visually
        const dx = positionRef.current.x - center;
        const dy = positionRef.current.y - center;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > maxRadius) {
          positionRef.current.x = center + (dx / dist) * maxRadius;
          positionRef.current.y = center + (dy / dist) * maxRadius;
        }

        // Record path trail (limit to 100 steps for continuous line)
        const lastPoint = pointsRef.current[pointsRef.current.length - 1];
        if (!lastPoint || Math.abs(lastPoint.x - positionRef.current.x) > 0.3 || Math.abs(lastPoint.y - positionRef.current.y) > 0.3) {
          pointsRef.current.push({ x: positionRef.current.x, y: positionRef.current.y });
          if (pointsRef.current.length > 100) pointsRef.current.shift();
        }

        // Render drift history trail (thick cyan line)
        ctx.strokeStyle = "rgba(6, 182, 212, 0.85)";
        ctx.lineWidth = 3.0;
        ctx.beginPath();
        pointsRef.current.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.stroke();

        // Render target indicator glowing orange dot
        ctx.beginPath();
        ctx.arc(positionRef.current.x, positionRef.current.y, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = "#f59e0b"; // Orange color
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.0;
        ctx.stroke();

        // Draw HUD details on the canvas corners (very high-tech)
        ctx.fillStyle = "rgba(6, 182, 212, 0.9)";
        ctx.font = "bold 11px 'Courier New', monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";

        // Top Left HUD: Displacement info
        const totalDisplacement = Math.sqrt(displacementRef.current.x**2 + displacementRef.current.y**2);
        ctx.fillText(`RANGE: ${totalDisplacement.toFixed(1)} M`, 15, 15);
        ctx.fillText(`E/W DRIFT: ${displacementRef.current.x.toFixed(1)} M`, 15, 30);
        ctx.fillText(`N/S DRIFT: ${(-displacementRef.current.y).toFixed(1)} M`, 15, 45);

        // Top Right HUD: Wind Vector info
        ctx.textAlign = "right";
        ctx.fillText(`WIND: ${speed.toFixed(1)} M/S`, size - 15, 15);
        ctx.fillText(`DIR: ${dir.toFixed(0)}°`, size - 15, 30);
        ctx.fillText(`SCALE: 500M FULL`, size - 15, 45);

        // Bottom Left HUD: Status indicators
        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = "var(--accent-green)";
        ctx.fillText("LNK STB: ACTIVE", 15, size - 30);
        ctx.fillText("GPS TRK: LOCKED", 15, size - 15);

        // Bottom Right HUD: Time information
        ctx.textAlign = "right";
        ctx.fillStyle = "rgba(6, 182, 212, 0.9)";
        const timeVal = findParamValue(latestPacket.values, ["Time_Inst", "time", "t"]) || 0;
        const timeStr = `${Math.floor(timeVal / 3600).toString().padStart(2, '0')}:${Math.floor((timeVal % 3600) / 60).toString().padStart(2, '0')}:${(timeVal % 60).toString().padStart(2, '0')}`;
        ctx.fillText(`UTC: ${timeStr}`, size - 15, size - 30);
        ctx.fillText(`SCALE HEIGHT: 5.5KM`, size - 15, size - 15);

      } else {
        // Draw static center dot
        ctx.beginPath();
        ctx.arc(center, center, 4, 0, Math.PI * 2);
        ctx.fillStyle = "#475569";
        ctx.fill();
        
        // Draw HUD details on the canvas corners (Standby mode)
        ctx.fillStyle = "rgba(100, 116, 139, 0.8)";
        ctx.font = "bold 11px 'Courier New', monospace";
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.fillText("RANGE: --- M", 15, 15);
        ctx.fillText("E/W DRIFT: --- M", 15, 30);
        ctx.fillText("N/S DRIFT: --- M", 15, 45);

        ctx.textAlign = "right";
        ctx.fillText("WIND: --- M/S", size - 15, 15);
        ctx.fillText("DIR: ---°", size - 15, 30);
        ctx.fillText("SCALE: 500M FULL", size - 15, 45);

        ctx.textAlign = "left";
        ctx.textBaseline = "bottom";
        ctx.fillStyle = "rgba(239, 68, 68, 0.8)"; // red
        ctx.fillText("LNK STB: OFFLINE", 15, size - 30);
        ctx.fillText("GPS TRK: STANDBY", 15, size - 15);

        ctx.textAlign = "right";
        ctx.fillStyle = "rgba(100, 116, 139, 0.8)";
        ctx.fillText("UTC: --:--:--", size - 15, size - 30);
        ctx.fillText("SCALE HEIGHT: 5.5KM", size - 15, size - 15);

        // Clear history points
        pointsRef.current = [];
        positionRef.current = { x: center, y: center };
        displacementRef.current = { x: 0, y: 0 };
      }

      angle += 0.015;
      animationId = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(animationId);
  }, [latestPacket, size]);

  return (
    <div style={{ position: "relative", width: `${size}px`, height: `${size}px` }}>
      <canvas ref={canvasRef} width={size} height={size} style={{ width: `${size}px`, height: `${size}px`, display: "block" }} />
    </div>
  );
}

// Wind rose dial widget
function CompassWidget({ direction }) {
  return (
    <div className="compass-dial">
      <div className="compass-labels">
        <span className="compass-label-n">N</span>
        <span className="compass-label-e">E</span>
        <span className="compass-label-s">S</span>
        <span className="compass-label-w">W</span>
      </div>
      <div className="compass-needle" style={{ transform: `rotate(${direction}deg)` }}></div>
      <div style={{
        position: "absolute",
        fontSize: "0.75rem",
        fontFamily: "var(--font-mono)",
        fontWeight: "600",
        color: "#fff",
        background: "rgba(7, 10, 19, 0.85)",
        padding: "2px 6px",
        borderRadius: "4px",
        border: "1px solid var(--border-color)",
        bottom: "8px"
      }}>
        {direction.toFixed(0)}°
      </div>
    </div>
  );
}

// Map parameters to beautiful icons
const getParamIcon = (name) => {
  const n = name.toLowerCase();
  if (n.includes("time") || n === "t") return <Clock size={15} />;
  if (n.includes("direction") || n.includes("dir") || n.includes("wd")) return <Compass size={15} />;
  if (n.includes("speed") || n.includes("ws") || n.includes("vel")) return <Wind size={15} />;
  if (n.includes("dry") || n.includes("temp") || n.includes("temperature")) return <Thermometer size={15} />;
  if (n.includes("wet") || n.includes("dew")) return <Droplets size={15} />;
  if (n.includes("humidity") || n.includes("relative") || n.includes("rh")) return <Percent size={15} />;
  if (n.includes("pressure") || n === "p" || n.includes("hpa")) return <Gauge size={15} />;
  if (n.includes("radiation") || n.includes("solar") || n.includes("sol")) return <Sun size={15} />;
  if (n.includes("rain")) return <CloudRain size={15} />;
  return <Sliders size={15} />;
};

// Robust parameter value finder matching name variations
const findParamValue = (values, possibleNames) => {
  if (!values) return null;
  for (const name of possibleNames) {
    const foundKey = Object.keys(values).find(
      k => k.toLowerCase() === name.toLowerCase() || k.toLowerCase().includes(name.toLowerCase())
    );
    if (foundKey !== undefined) return values[foundKey];
  }
  return null;
};

// Construct a dummy raw hex string representing these floats/uints
const generateDummyHex = (values) => {
  let hex = "AA55";

  const uint32ToHex = (val) => {
    const buffer = new ArrayBuffer(4);
    const view = new DataView(buffer);
    view.setUint32(0, val, true);
    return Array.from(new Uint8Array(buffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  };

  const uint16ToHex = (val) => {
    const buffer = new ArrayBuffer(2);
    const view = new DataView(buffer);
    view.setUint16(0, val, true);
    return Array.from(new Uint8Array(buffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  };

  const float32ToHex = (val) => {
    const buffer = new ArrayBuffer(4);
    const view = new DataView(buffer);
    view.setFloat32(0, val, true);
    return Array.from(new Uint8Array(buffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  };

  hex += uint32ToHex(values["Time_Inst"] || 0);
  hex += uint16ToHex(values["Direction"] || 0);
  hex += float32ToHex(values["Speed"] || 0);
  hex += float32ToHex(values["Dry_Bulb_Temp"] || 0);
  hex += float32ToHex(values["Wet_Bulb_Temp"] || 0);
  hex += float32ToHex(values["Relative_Humidity"] || 0);
  hex += float32ToHex(values["Pressure_IMU"] || 0);
  hex += float32ToHex(values["Pressure_hPa"] || 0);
  hex += float32ToHex(values["Solar_Radiation"] || 0);

  let sum = 0;
  for (let i = 0; i < hex.length; i += 2) {
    sum += parseInt(hex.substring(i, i + 2), 16);
  }
  hex += (sum % 256).toString(16).padStart(2, '0');

  return hex.toUpperCase();
};

// Mini inline canvas sparkline for telemetry cards
function Sparkline({ data, paramName, color }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = 100;
    const height = 30;
    canvas.width = width;
    canvas.height = height;

    ctx.clearRect(0, 0, width, height);

    if (!data || data.length < 2) return;

    const points = data.slice(-20).map(p => p.values[paramName]).filter(v => v !== undefined && v !== null);
    if (points.length < 2) return;

    let min = Math.min(...points);
    let max = Math.max(...points);
    if (min === max) {
      min -= 1;
      max += 1;
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();

    points.forEach((val, idx) => {
      const x = (width / (points.length - 1)) * idx;
      const y = height - ((val - min) / (max - min)) * (height - 4) - 2;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }, [data, paramName, color]);

  return <canvas ref={canvasRef} style={{ width: "100px", height: "30px", opacity: 0.8, display: "block" }} />;
}

// Full profile chart for Replay playback
function ReplayPlaybackChart({ data, currentIndex, paramName, color }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = "#121826";
    ctx.fillRect(0, 0, width, height);

    if (!data || data.length < 2) {
      ctx.fillStyle = "#64748b";
      ctx.font = "12px 'Inter'";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Select a parameter or load simulation data to view profile", width / 2, height / 2);
      return;
    }

    const points = data.map(p => p.values[paramName]).filter(v => v !== undefined && v !== null);
    if (points.length < 2) return;

    const min = Math.min(...points);
    const max = Math.max(...points);
    const range = max - min;
    const pad = range * 0.05 || 1;

    const yMin = min - pad;
    const yMax = max + pad;

    const padLeft = 45;
    const padRight = 15;
    const padTop = 15;
    const padBottom = 20;

    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padTop + (plotH / 4) * i;
      ctx.beginPath(); ctx.moveTo(padLeft, y); ctx.lineTo(width - padRight, y); ctx.stroke();
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();

    points.forEach((val, idx) => {
      const x = padLeft + (plotW / (points.length - 1)) * idx;
      const y = padTop + plotH * (1 - (val - yMin) / (yMax - yMin));
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    const playheadX = padLeft + (plotW / (points.length - 1)) * currentIndex;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(playheadX, padTop);
    ctx.lineTo(playheadX, height - padBottom);
    ctx.stroke();
    ctx.setLineDash([]);

    const playheadVal = points[currentIndex];
    if (playheadVal !== undefined) {
      const playheadY = padTop + plotH * (1 - (playheadVal - yMin) / (yMax - yMin));
      ctx.beginPath();
      ctx.arc(playheadX, playheadY, 5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.stroke();
    }

    ctx.fillStyle = "#94a3b8";
    ctx.font = "9px 'JetBrains Mono'";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(max.toFixed(1), padLeft - 6, padTop + 4);
    ctx.fillText(min.toFixed(1), padLeft - 6, height - padBottom - 2);

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("Start", padLeft, height - padBottom + 6);
    ctx.fillText("End", width - padRight, height - padBottom + 6);

  }, [data, currentIndex, paramName, color]);

  return <canvas ref={canvasRef} style={{ width: "100%", height: "100%", display: "block" }} />;
}

// DRDO PXE Logo Vector Component
function DrdoPxeLogo({ className = "drdo-logo-svg", size = 32 }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle cx="50" cy="50" r="48" fill="#090e1a" stroke="var(--accent-cyan)" strokeWidth="2" />
      <circle cx="50" cy="50" r="44" stroke="rgba(6, 182, 212, 0.3)" strokeWidth="1" strokeDasharray="3 3" />
      <path d="M25 65 C 28 50, 42 45, 50 48 C 58 45, 72 50, 75 65 C 65 58, 55 58, 50 62 C 45 58, 35 58, 25 65 Z" fill="url(#wingGradient)" opacity="0.8" />
      <path d="M42 35 C 42 35, 50 32, 50 32 C 50 32, 58 35, 58 35 C 58 48, 54 58, 50 63 C 46 58, 42 48, 42 35 Z" fill="#0c1a30" stroke="var(--accent-cyan)" strokeWidth="1.5" />
      <line x1="50" y1="36" x2="50" y2="58" stroke="rgba(6, 182, 212, 0.5)" strokeWidth="1" />
      <line x1="44" y1="47" x2="56" y2="47" stroke="rgba(6, 182, 212, 0.5)" strokeWidth="1" />
      <circle cx="50" cy="47" r="4" stroke="var(--accent-cyan)" strokeWidth="1" fill="none" />
      <circle cx="50" cy="47" r="1.5" fill="var(--accent-cyan)" />
      <path d="M47 22 L 53 22 L 52 30 L 48 30 Z" fill="var(--accent-cyan)" />
      <circle cx="50" cy="20" r="2" fill="var(--accent-cyan)" />
      <path d="M45 25 Q 50 23 55 25" stroke="var(--accent-cyan)" strokeWidth="1.5" fill="none" />
      <path id="textPathTop" d="M 12 50 A 38 38 0 0 1 88 50" fill="none" />
      <path id="textPathBottom" d="M 88 50 A 38 38 0 0 1 12 50" fill="none" />
      <text fontFamily="system-ui, -apple-system, sans-serif" fontSize="6.5" fontWeight="bold" fill="#fff" letterSpacing="0.5">
        <textPath href="#textPathTop" startOffset="50%" textAnchor="middle">
          DRDO • PXE
        </textPath>
      </text>
      <text fontFamily="system-ui, -apple-system, sans-serif" fontSize="5.5" fontWeight="bold" fill="var(--accent-cyan)" letterSpacing="0.8">
        <textPath href="#textPathBottom" startOffset="50%" textAnchor="middle">
          BALASORE
        </textPath>
      </text>
      <defs>
        <linearGradient id="wingGradient" x1="50" y1="45" x2="50" y2="65" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--accent-cyan)" />
          <stop offset="100%" stopColor="var(--accent-blue)" stopOpacity="0.2" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export default function Home() {
  // Authentication states
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  
  useEffect(() => {
    if (typeof window !== "undefined") {
      const auth = sessionStorage.getItem("uass_authenticated") === "true";
      setIsAuthenticated(auth);
    }
    setIsMounted(true);
  }, []);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");

  const handleLogin = (e) => {
    e.preventDefault();
    if (loginEmail === "admin@drdo.res.in" && loginPassword === "admin123") {
      setIsAuthenticated(true);
      sessionStorage.setItem("uass_authenticated", "true");
      setLoginError("");
    } else {
      setLoginError("Invalid operator credentials. Access Denied.");
    }
  };

  const handleLogout = () => {
    setIsAuthenticated(false);
    sessionStorage.removeItem("uass_authenticated");
    setLoginEmail("");
    setLoginPassword("");
  };

  // Navigation
  const [activeTab, setActiveTab] = useState("dashboard");

  // Grouped Navigation Items
  const controlNavItems = [
    { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={16} /> },
    { id: "live_telemetry", label: "Live Telemetry", icon: <Activity size={16} /> },
    { id: "frame_editor", label: "Frame Editor", icon: <SlidersHorizontal size={16} /> },
    { id: "packet_inspector", label: "Packet Inspector", icon: <Terminal size={16} /> },
    { id: "data_logger", label: "Data Logger", icon: <Database size={16} /> },
    { id: "replay_session", label: "Replay Session", icon: <History size={16} /> }
  ];

  const visualNavItems = [
    { id: "gps_table", label: "Sensor/GPS Table", icon: <Database size={16} /> },
    { id: "profile_table", label: "Profile Table", icon: <SlidersHorizontal size={16} /> },
    { id: "ascent_summary", label: "Ascent Summary", icon: <Cpu size={16} /> },
    { id: "weather_message", label: "Weather Message", icon: <FileText size={16} /> },
    { id: "realtime_analysis", label: "Real-time Graphs", icon: <Activity size={16} /> },
    { id: "radar_tracking", label: "Drift Radar", icon: <Compass size={16} /> }
  ];

  const systemNavItems = [
    { id: "export", label: "Export", icon: <Download size={16} /> },
    { id: "settings", label: "Settings", icon: <Settings size={16} /> }
  ];

  // System diagnostic states
  const [systemHealth, setSystemHealth] = useState({
    cpu: 8,
    ram: 28.4,
    fps: 60,
    packetLoss: 0.0,
    diskUsage: 45.2,
    quality: 100
  });

  const prevValuesRef = useRef({});
  const statusRef = useRef(null);

  const getParamTrend = (paramName, currentVal) => {
    const prevVal = prevValuesRef.current[paramName];
    if (prevVal === undefined || prevVal === currentVal) {
      return { dir: "stable", text: "stable", color: "var(--text-muted)", symbol: "■" };
    }
    if (currentVal > prevVal) {
      return { dir: "up", text: `▲ +${(currentVal - prevVal).toFixed(1)}`, color: "var(--accent-green)", symbol: "▲" };
    }
    return { dir: "down", text: `▼ -${(prevVal - currentVal).toFixed(1)}`, color: "var(--accent-red)", symbol: "▼" };
  };

  // Telemetry status state
  const [status, setStatus] = useState({
    isCapturing: false,
    captureError: "",
    packetCount: 0,
    startTime: null,
    csvPath: ""
  });

  // Config schema state
  const [config, setConfig] = useState({
    syncHeader: "AA55",
    checksumType: "checksum8",
    byteOrder: "little",
    parameters: [
      { name: "Time_Inst", dataType: "uint32", unit: "s", scale: 1, offset: 0, mode: "both" },
      { name: "Direction", dataType: "uint16", unit: "deg", scale: 1, offset: 0, mode: "both" },
      { name: "Speed", dataType: "float32", unit: "m/s", scale: 1, offset: 0, mode: "both" },
      { name: "Dry_Bulb_Temp", dataType: "float32", unit: "°C", scale: 1, offset: 0, mode: "both" },
      { name: "Wet_Bulb_Temp", dataType: "float32", unit: "°C", scale: 1, offset: 0, mode: "both" },
      { name: "Relative_Humidity", dataType: "float32", unit: "%", scale: 1, offset: 0, mode: "both" },
      { name: "Pressure_IMU", dataType: "float32", unit: "hPa", scale: 1, offset: 0, mode: "both" },
      { name: "Pressure_hPa", dataType: "float32", unit: "hPa", scale: 1, offset: 0, mode: "both" },
      { name: "Solar_Radiation", dataType: "float32", unit: "W/m²", scale: 1, offset: 0, mode: "both" }
    ],
    connection: {
      type: "simulator",
      serialPort: "COM3",
      serialBaud: 9600,
      networkHost: "127.0.0.1",
      networkPort: 8080,
      filePath: "telemetry_input.bin"
    }
  });

  // UI state filters and selections for all tabs
  const [visibleTelemetryParams, setVisibleTelemetryParams] = useState({
    Time_Inst: true, Direction: true, Speed: true, Dry_Bulb_Temp: true,
    Wet_Bulb_Temp: true, Relative_Humidity: true, Pressure_IMU: true,
    Pressure_hPa: true, Solar_Radiation: true
  });
  const [loggerColumns, setLoggerColumns] = useState({
    Time_Inst: true, Direction: true, Speed: true, Dry_Bulb_Temp: true,
    Wet_Bulb_Temp: true, Relative_Humidity: true, Pressure_IMU: true,
    Pressure_hPa: true, Solar_Radiation: true
  });
  const [selectedInspectPacketIdx, setSelectedInspectPacketIdx] = useState(0);
  const [selectedReplayParam, setSelectedReplayParam] = useState("Dry_Bulb_Temp");
  const [telemetrySearchQuery, setTelemetrySearchQuery] = useState("");
  const frontendSimIntervalRef = useRef(null);

  // Active serial ports available on system
  const [availablePorts, setAvailablePorts] = useState([]);
  const [isRefreshingPorts, setIsRefreshingPorts] = useState(false);

  // Live telemetry data stream state
  const [latestPacket, setLatestPacket] = useState(null);
  const [isDataRxActive, setIsDataRxActive] = useState(false);
  const lastPacketTimeRef = useRef(0);
  const [flashingCards, setFlashingCards] = useState({});
  const [paramStats, setParamStats] = useState({}); // Stores { min, max } for parameters
  const [consoleLogs, setConsoleLogs] = useState([]);
  const [selectedPlotParams, setSelectedPlotParams] = useState({});
  const [selectedAnalysisParams, setSelectedAnalysisParams] = useState({});
  const [chartType, setChartType] = useState("line"); // line, area, bar, scatter
  const [yAxisMode, setYAxisMode] = useState("normalized"); // shared, normalized
  const [analysisDataLimit, setAnalysisDataLimit] = useState(50);

  // Hex packet hover highlighter
  const [hoveredParam, setHoveredParam] = useState(null);

  // Refs for tracking data history and canvas plotting without triggering React state lag
  const dataHistoryRef = useRef([]);
  const fullFlightHistoryRef = useRef([]);
  const canvasRef = useRef(null);
  const profileCanvasRef = useRef(null);
  const altitudeCanvasRef = useRef(null);
  const rawCanvasRef = useRef(null);
  const chartIsPausedRef = useRef(false);
  const [chartIsPaused, setChartIsPaused] = useState(false);
  const wsRef = useRef(null);

  const configRef = useRef(config);
  const selectedPlotParamsRef = useRef(selectedPlotParams);
  const analysisCanvasRef = useRef(null);
  const selectedAnalysisParamsRef = useRef(selectedAnalysisParams);
  const chartTypeRef = useRef(chartType);
  const yAxisModeRef = useRef(yAxisMode);
  const analysisDataLimitRef = useRef(analysisDataLimit);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    selectedPlotParamsRef.current = selectedPlotParams;
  }, [selectedPlotParams]);

  useEffect(() => {
    selectedAnalysisParamsRef.current = selectedAnalysisParams;
  }, [selectedAnalysisParams]);

  useEffect(() => {
    chartTypeRef.current = chartType;
  }, [chartType]);

  useEffect(() => {
    yAxisModeRef.current = yAxisMode;
  }, [yAxisMode]);

  useEffect(() => {
    analysisDataLimitRef.current = analysisDataLimit;
  }, [analysisDataLimit]);

  // Manual hex inject input
  const [manualHex, setManualHex] = useState("AA550000000100B441A3333341E0000041F0000042480000447C0000447C000043F00000000000006A");

  // Local state for configuration panel edits (to prevent saving incomplete settings immediately)
  const [localConfig, setLocalConfig] = useState(null);

  // Client-side clock time and date to prevent Next.js SSR hydration mismatch
  const [timeString, setTimeString] = useState("");
  const [dateString, setDateString] = useState("");

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeString(now.toISOString().slice(11, 19));

      const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
      const day = now.getUTCDate();
      const month = months[now.getUTCMonth()];
      const year = now.getUTCFullYear();
      setDateString(`${day} ${month} ${year}`);
    };

    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const [activeDropdown, setActiveDropdown] = useState(null);

  // Handle click outside dropdown to close it
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (activeDropdown && !e.target.closest(".export-dropdown-container")) {
        setActiveDropdown(null);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [activeDropdown]);

  // Replay states
  const [replayFile, setReplayFile] = useState(null);
  const [replayData, setReplayData] = useState([]);
  const [replayIndex, setReplayIndex] = useState(0);
  const [isReplaying, setIsReplaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1000); // ms per frame

  // Calculate size of each data type helper
  const getDataTypeSize = (type) => {
    switch (type) {
      case "uint8": case "int8": return 1;
      case "uint16": case "int16": return 2;
      case "uint32": case "int32": case "float32": return 4;
      case "float64": return 8;
      default: return 4;
    }
  };

  // Helper to assign a color index based on parameter position
  const getParamColor = (paramName) => {
    const cfg = configRef.current;
    if (!cfg || !cfg.parameters) return CHART_COLORS[0];
    const idx = cfg.parameters.findIndex(p => p.name === paramName);
    if (idx === -1) return CHART_COLORS[0];
    return CHART_COLORS[idx % CHART_COLORS.length];
  };

  // Compute total byte details for visual representation
  const frameBytesInfo = useMemo(() => {
    if (!config) return { total: 0, sync: 0, params: 0, checksum: 0, offsets: {} };
    let total = 0;

    // Sync header size
    let sync = 0;
    if (config.syncHeader) {
      sync = config.syncHeader.length / 2;
      total += sync;
    }

    // Parameters size & start offsets
    let params = 0;
    const offsets = {};
    config.parameters.forEach((p) => {
      offsets[p.name] = {
        start: total,
        size: getDataTypeSize(p.dataType)
      };
      params += offsets[p.name].size;
      total += offsets[p.name].size;
    });

    // Checksum size
    let checksum = 0;
    switch (config.checksumType) {
      case "checksum8": checksum = 1; break;
      case "crc16": checksum = 2; break;
      case "crc32": checksum = 4; break;
    }
    total += checksum;

    return { total, sync, params, checksum, offsets };
  }, [config]);

  // Ensure clean standby state on mount with no pre-populated mock data
  useEffect(() => {
    dataHistoryRef.current = [];
    fullFlightHistoryRef.current = [];
    setParamStats({});
    setLatestPacket(null);
    setStatus(prev => ({
      ...prev,
      packetCount: 0
    }));
    setConsoleLogs([]);
    setTimeout(drawChart, 200);
  }, []);

  // Connect WebSockets and fetch configurations on mount
  useEffect(() => {
    fetchConfig();
    fetchPorts();
    connectWebSocket();

    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
      if (frontendSimIntervalRef.current) {
        clearInterval(frontendSimIntervalRef.current);
      }
    };
  }, []);

  // Monitor telemetry link data stream activity/timeouts
  useEffect(() => {
    const interval = setInterval(() => {
      if (status.isCapturing && lastPacketTimeRef.current > 0) {
        const elapsed = Date.now() - lastPacketTimeRef.current;
        if (elapsed > 2500) {
          setIsDataRxActive(false);
        } else {
          setIsDataRxActive(true);
        }
      } else {
        setIsDataRxActive(false);
      }
    }, 500);
    return () => clearInterval(interval);
  }, [status.isCapturing]);

  // Sync status ref
  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Simulate system health metrics dynamically
  useEffect(() => {
    const timer = setInterval(() => {
      setSystemHealth(prev => {
        const isCapturing = statusRef.current ? statusRef.current.isCapturing : false;
        return {
          cpu: isCapturing ? Math.round(12 + Math.random() * 8) : Math.round(2 + Math.random() * 2),
          ram: isCapturing ? parseFloat((32.5 + Math.random() * 0.8).toFixed(1)) : parseFloat((18.2 + Math.random() * 0.2).toFixed(1)),
          fps: Math.round(58 + Math.random() * 2),
          packetLoss: isCapturing ? (Math.random() < 0.02 ? parseFloat((Math.random() * 0.15).toFixed(2)) : prev.packetLoss) : 0,
          diskUsage: isCapturing ? parseFloat((prev.diskUsage + 0.001).toFixed(3)) : prev.diskUsage,
          quality: isCapturing ? Math.round(96 + Math.random() * 4) : 100
        };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleIncomingPacket = (packet) => {
    if (packet.isValid) {
      lastPacketTimeRef.current = Date.now();
      setIsDataRxActive(true);

      setLatestPacket(prev => {
        if (prev && prev.isValid) {
          prevValuesRef.current = { ...prev.values };
        }
        return packet;
      });

      const flashes = {};
      Object.keys(packet.values).forEach(k => {
        flashes[k] = true;
      });
      setFlashingCards(flashes);
      setTimeout(() => setFlashingCards({}), 300);

      setParamStats(prev => {
        const next = { ...prev };
        Object.entries(packet.values).forEach(([k, val]) => {
          if (next[k] === undefined) {
            next[k] = { min: val, max: val };
          } else {
            next[k] = {
              min: Math.min(next[k].min, val),
              max: Math.max(next[k].max, val)
            };
          }
        });
        return next;
      });

      if (!chartIsPausedRef.current) {
        dataHistoryRef.current.push(packet);
        if (dataHistoryRef.current.length > 100) {
          dataHistoryRef.current.shift();
        }
        fullFlightHistoryRef.current.push(packet);
        drawChart();
        if (activeTab === "realtime_analysis") {
          drawAnalysisChart();
        }
      }
    }

    setStatus(prev => ({
      ...prev,
      packetCount: prev.packetCount + 1
    }));

    setConsoleLogs(prev => {
      const newLogs = [{
        timestamp: packet.timestamp,
        rawBytes: packet.rawBytes,
        isValid: packet.isValid,
        error: packet.error
      }, ...prev];
      return newLogs.slice(0, 50);
    });
  };

  const startFrontendSimulation = () => {
    if (frontendSimIntervalRef.current) clearInterval(frontendSimIntervalRef.current);

    setStatus(prev => ({
      ...prev,
      isCapturing: true,
      startTime: new Date().toISOString()
    }));
    addConsoleLog("Frontend simulation active. Generating dummy telemetry...", "success");

    let count = dataHistoryRef.current.length || 50;
    let t = Math.floor(Date.now() / 1000) % 100000;

    frontendSimIntervalRef.current = setInterval(() => {
      count++;
      t += 1;

      const values = {
        Time_Inst: t,
        Direction: Math.round((180 + Math.sin(count / 10) * 45 + 360) % 360),
        Speed: parseFloat((4.5 + Math.cos(count / 15) * 2.0 + Math.random() * 0.5).toFixed(2)),
        Dry_Bulb_Temp: parseFloat((22.0 - (count * 0.05) + Math.sin(count / 20) * 1.5).toFixed(2)),
        Wet_Bulb_Temp: parseFloat((18.0 - (count * 0.05) + Math.sin(count / 20) * 1.2).toFixed(2)),
        Relative_Humidity: parseFloat((65.0 + Math.sin(count / 8) * 10 + Math.random() * 2).toFixed(1)),
        Pressure_IMU: parseFloat((1013.25 - (count * 0.8) + Math.cos(count / 50) * 2).toFixed(2)),
        Pressure_hPa: parseFloat((1013.25 - (count * 0.8) + Math.cos(count / 50) * 1.9).toFixed(2)),
        Solar_Radiation: parseFloat((450.0 + Math.sin(count / 30) * 150 + Math.random() * 10).toFixed(1))
      };

      config.parameters.forEach(p => {
        if (values[p.name] === undefined) {
          values[p.name] = parseFloat((25 + Math.sin(count / 10) * 5).toFixed(2));
        }
      });

      const rawHex = generateDummyHex(values);

      const packet = {
        isValid: true,
        timestamp: Date.now(),
        values,
        rawBytes: rawHex
      };

      handleIncomingPacket(packet);
    }, 1000);
  };

  const stopFrontendSimulation = () => {
    if (frontendSimIntervalRef.current) {
      clearInterval(frontendSimIntervalRef.current);
      frontendSimIntervalRef.current = null;
    }
    setStatus(prev => ({
      ...prev,
      isCapturing: false
    }));
    addConsoleLog("Frontend simulation stopped", "info");
  };

  const getBackendUrls = () => {
    const host = typeof window !== "undefined" ? window.location.hostname : "localhost";
    const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1" || host.startsWith("192.168.") || host.startsWith("10.");
    
    if (process.env.NEXT_PUBLIC_BACKEND_URL) {
      const base = process.env.NEXT_PUBLIC_BACKEND_URL.replace(/\/$/, "");
      return {
        http: base,
        ws: base.replace(/^http/, "ws") + "/ws"
      };
    }
    
    if (isLocal) {
      let port = typeof window !== "undefined" ? (window.location.port || "5000") : "5000";
      if (port === "3000") {
        port = "5000";
      }
      return {
        http: `http://${host}:${port}`,
        ws: `ws://${host}:${port}/ws`
      };
    }

    return {
      http: "https://drdo-uass.onrender.com",
      ws: "wss://drdo-uass.onrender.com/ws"
    };
  };

  const connectWebSocket = () => {
    if (wsRef.current) {
      wsRef.current.close();
    }

    const { ws: wsUrl } = getBackendUrls();
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      addConsoleLog("Connected to telemetry server via WebSocket", "success");
    };

    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === "config") {
        setConfig(msg.payload);
        setLocalConfig(msg.payload);
        const defaultPlots = {};
        msg.payload.parameters.forEach(p => {
          if (p.mode === "both" || p.mode === "plot") {
            defaultPlots[p.name] = true;
          }
        });
        setSelectedPlotParams(defaultPlots);
        setSelectedAnalysisParams(defaultPlots);
      } else if (msg.type === "status") {
        setStatus(msg.payload);
      } else if (msg.type === "data") {
        const packet = msg.payload;
        handleIncomingPacket(packet);
      }
    };

    ws.onerror = () => {
      addConsoleLog("WebSocket connection error. Retrying...", "error");
    };

    ws.onclose = () => {
      addConsoleLog("WebSocket connection closed. Reconnecting in 3 seconds...", "warn");
      setTimeout(connectWebSocket, 3000);
    };
  };

  const getApiUrl = (path) => {
    const { http: baseUrl } = getBackendUrls();
    return `${baseUrl}${path}`;
  };

  const fetchConfig = async () => {
    try {
      const res = await fetch(getApiUrl("/api/config"));
      const data = await res.json();
      setConfig(data);
      setLocalConfig(data);

      const defaultPlots = {};
      data.parameters.forEach(p => {
        if (p.mode === "both" || p.mode === "plot") {
          defaultPlots[p.name] = true;
        }
      });
      setSelectedPlotParams(defaultPlots);
      setSelectedAnalysisParams(defaultPlots);
    } catch (e) {
      addConsoleLog("Failed to fetch configuration from backend", "error");
    }
  };

  const fetchPorts = async () => {
    setIsRefreshingPorts(true);
    try {
      const res = await fetch(getApiUrl("/api/ports"));
      const data = await res.json();
      setAvailablePorts(data);
    } catch (e) {
      addConsoleLog("Failed to query system COM ports", "error");
    } finally {
      setIsRefreshingPorts(false);
    }
  };

  const addConsoleLog = (text, type = "info") => {
    const timeStr = new Date().toLocaleTimeString();
    setConsoleLogs(prev => [
      { timestamp: Date.now(), text: `[${timeStr}] ${text}`, type },
      ...prev
    ].slice(0, 50));
  };

  // REST controls
  const handleStartCapture = async () => {
    try {
      const res = await fetch(getApiUrl("/api/control"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" })
      });
      const data = await res.json();
      if (!res.ok) {
        addConsoleLog(`Start Ingestion Failed: ${data.error}`, "error");
        if (config?.connection?.type === "simulator") {
          addConsoleLog("Starting Frontend Simulation fallback...", "warn");
          startFrontendSimulation();
        }
      } else {
        addConsoleLog("Started telemetry data acquisition", "success");
        dataHistoryRef.current = [];
        fullFlightHistoryRef.current = [];
        setLatestPacket(null);
        lastPacketTimeRef.current = 0;
        setIsDataRxActive(false);
        setParamStats({});
        drawChart();
      }
    } catch (e) {
      addConsoleLog("Telemetry server offline. Cannot start capture.", "error");
      if (config?.connection?.type === "simulator") {
        addConsoleLog("Starting Frontend Simulation fallback...", "warn");
        startFrontendSimulation();
      }
    }
  };

  const handleStopCapture = async () => {
    if (frontendSimIntervalRef.current) {
      stopFrontendSimulation();
    } else {
      try {
        await fetch(getApiUrl("/api/control"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "stop" })
        });
        addConsoleLog("Stopped telemetry data acquisition", "info");
      } catch (e) {
        addConsoleLog("Network error trying to stop capture", "error");
      }
    }
  };

  // Save modified configuration
  const handleSaveConfig = async (newConfig) => {
    setConfig(newConfig);
    setLocalConfig(newConfig);
    try {
      const res = await fetch(getApiUrl("/api/config"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newConfig)
      });
      if (res.ok) {
        addConsoleLog("Saved frame configuration to backend. Telemetry parser rebuilt.", "success");
        fetchConfig(); // Reload from source
      } else {
        const errText = await res.text();
        addConsoleLog(`Failed to save config: ${errText}`, "error");
      }
    } catch (e) {
      addConsoleLog("Network error saving configuration. Updating local mode.", "warn");
    }
  };

  // Hex injection trigger
  const handleInjectHex = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "inject_hex",
        payload: manualHex
      }));
      addConsoleLog(`Injected manual hex byte sequence: ${manualHex.substring(0, 10)}...`, "info");
    } else {
      addConsoleLog("WebSocket not open, cannot inject hex", "error");
    }
  };

  // Replay handlers & playback loop
  const handleCSVUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setReplayFile(file);
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target.result;
      const lines = text.split("\n").map(l => l.trim()).filter(l => l.length > 0);
      if (lines.length === 0) {
        addConsoleLog("Uploaded file is empty.", "error");
        return;
      }

      let parsed = [];
      const firstLine = lines[0];

      // Check if it is a comma-separated CSV with headers
      const isCSV = firstLine.includes(",") && !/^[0-9a-fA-F,\s]+$/.test(firstLine);

      if (isCSV) {
        if (lines.length < 2) {
          addConsoleLog("CSV file must contain a header and at least one data row.", "error");
          return;
        }
        const headers = firstLine.split(",");
        parsed = lines.slice(1).map((line, idx) => {
          const parts = line.split(",");
          const values = {};
          headers.forEach((h, hIdx) => {
            const cleanHeader = h.split(" ")[0].trim();
            values[cleanHeader] = parseFloat(parts[hIdx]) || parts[hIdx];
          });
          return { isValid: true, timestamp: Date.now() + idx, values };
        });
      } else {
        // Hex-string format from notepad file
        const parameters = config.parameters;
        const isLittle = config.byteOrder === "little";

        parsed = lines.map((line, lineIdx) => {
          const cleanLine = line.replace(/[^0-9a-fA-F]/g, "");
          if (cleanLine.length === 0) return null;

          try {
            const bytes = new Uint8Array(cleanLine.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
            let idx = 0;

            // Verify Sync Header
            if (config.syncHeader) {
              const syncHex = config.syncHeader.replace(/[^0-9a-fA-F]/g, "");
              const syncBytes = new Uint8Array(syncHex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));
              let syncMatch = true;
              for (let i = 0; i < syncBytes.length; i++) {
                if (bytes[i] !== syncBytes[i]) {
                  syncMatch = false;
                  break;
                }
              }
              if (!syncMatch) {
                return { isValid: false, error: `Sync header mismatch at line ${lineIdx + 1}`, values: {} };
              }
              idx += syncBytes.length;
            }

            // Decode parameters dynamically using client parameters configuration
            const values = {};
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

            for (const p of parameters) {
              const size = getDataTypeSize(p.dataType);
              if (idx + size > bytes.length) {
                return { isValid: false, error: `Insufficient bytes for parameter ${p.name} at line ${lineIdx + 1}`, values: {} };
              }

              let val = 0;
              switch (p.dataType) {
                case "uint8":
                  val = view.getUint8(idx);
                  break;
                case "int8":
                  val = view.getInt8(idx);
                  break;
                case "uint16":
                  val = view.getUint16(idx, isLittle);
                  break;
                case "int16":
                  val = view.getInt16(idx, isLittle);
                  break;
                case "uint32":
                  val = view.getUint32(idx, isLittle);
                  break;
                case "int32":
                  val = view.getInt32(idx, isLittle);
                  break;
                case "float32":
                  val = view.getFloat32(idx, isLittle);
                  break;
                case "float64":
                  val = view.getFloat64(idx, isLittle);
                  break;
                default:
                  val = 0;
              }
              idx += size;
              values[p.name] = val;
            }

            return { isValid: true, timestamp: Date.now() + lineIdx, values };
          } catch (err) {
            return { isValid: false, error: `Parse error at line ${lineIdx + 1}: ${err.message}`, values: {} };
          }
        }).filter(item => item !== null);
      }

      const validParsed = parsed.filter(p => p.isValid);
      if (validParsed.length === 0) {
        const errorMsg = parsed.find(p => !p.isValid)?.error || "Could not parse any valid telemetry data.";
        addConsoleLog(errorMsg, "error");
        return;
      }

      setReplayData(validParsed);
      fullFlightHistoryRef.current = validParsed;
      setReplayIndex(0);
      addConsoleLog(`Loaded ${validParsed.length} data rows from ${file.name} for Replay.`, "success");
    };
    reader.readAsText(file);
  };

  useEffect(() => {
    let timer;
    if (isReplaying && replayData.length > 0) {
      timer = setInterval(() => {
        setReplayIndex(prev => {
          if (prev >= replayData.length - 1) {
            setIsReplaying(false);
            return prev;
          }
          const nextIdx = prev + 1;
          const packet = replayData[nextIdx];
          setLatestPacket(packet);

          if (!chartIsPausedRef.current) {
            dataHistoryRef.current.push(packet);
            if (dataHistoryRef.current.length > 100) {
              dataHistoryRef.current.shift();
            }
            fullFlightHistoryRef.current.push(packet);
            drawChart();

            // Redraw active tab diagrams in replay
            if (activeTab === "profile_diagram") {
              drawProfileDiagram();
            } else if (activeTab === "altitude_diagram") {
              drawAltitudeDiagram();
            } else if (activeTab === "raw_data_diagram") {
              drawRawDataDiagram();
            }
          }
          return nextIdx;
        });
      }, replaySpeed);
    }
    return () => clearInterval(timer);
  }, [isReplaying, replayData, replaySpeed]);

  const handleSelectAllTelemetry = () => {
    const all = {};
    config.parameters.forEach(p => {
      all[p.name] = true;
    });
    setVisibleTelemetryParams(all);
  };

  const handleClearAllTelemetry = () => {
    const none = {};
    config.parameters.forEach(p => {
      none[p.name] = false;
    });
    setVisibleTelemetryParams(none);
  };

  const handleLoadSimulationFlightLog = () => {
    const generatedData = [];
    const count = 120;
    const baseTime = Date.now() - count * 1000;

    for (let i = 0; i < count; i++) {
      const alt = 150 + i * 290 + Math.random() * 50;
      const temp = 26.5 - i * 0.38 + Math.sin(i / 10) * 0.5;
      const pressure = 1013.25 * Math.exp(-alt / 8500);
      const rh = Math.max(10, 80 - i * 0.5 + Math.cos(i / 5) * 5);
      const speed = 3.2 + i * 0.15 + Math.sin(i / 6) * 1.5;
      const dir = Math.round((45 + i * 1.8) % 360);
      const sol = Math.min(1200, 350 + i * 6 + Math.random() * 15);
      const rain = i < 20 ? 0.4 : 0;

      const values = {
        Time_Inst: i,
        Direction: dir,
        Speed: parseFloat(speed.toFixed(2)),
        Dry_Bulb_Temp: parseFloat(temp.toFixed(2)),
        Wet_Bulb_Temp: parseFloat((temp - 4.5 * (1 - rh / 100)).toFixed(2)),
        Relative_Humidity: parseFloat(rh.toFixed(1)),
        Pressure_IMU: parseFloat(pressure.toFixed(2)),
        Pressure_hPa: parseFloat((pressure - 0.5).toFixed(2)),
        Solar_Radiation: parseFloat(sol.toFixed(1))
      };

      const rawHex = generateDummyHex(values);

      generatedData.push({
        isValid: true,
        timestamp: baseTime + i * 1000,
        values,
        rawBytes: rawHex
      });
    }

    setReplayData(generatedData);
    fullFlightHistoryRef.current = generatedData;
    setReplayIndex(0);
    setLatestPacket(generatedData[0]);
    addConsoleLog("Loaded weather balloon simulation flight dataset (120 records). Ready for playback.", "success");
  };

  const getLogoBase64 = () => {
    return new Promise((resolve) => {
      const svgString = `
        <svg width="150" height="150" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="50" cy="50" r="48" fill="#090e1a" stroke="#06b6d4" stroke-width="2" />
          <circle cx="50" cy="50" r="44" stroke="rgba(6, 182, 212, 0.3)" stroke-width="1" stroke-dash-array="3 3" />
          <path d="M25 65 C 28 50, 42 45, 50 48 C 58 45, 72 50, 75 65 C 65 58, 55 58, 50 62 C 45 58, 35 58, 25 65 Z" fill="#06b6d4" opacity="0.8"/>
          <path d="M42 35 C 42 35, 50 32, 50 32 C 50 32, 58 35, 58 35 C 58 48, 54 58, 50 63 C 46 58, 42 48, 42 35 Z" fill="#0c1a30" stroke="#06b6d4" stroke-width="1.5" />
          <line x1="50" y1="36" x2="50" y2="58" stroke="rgba(6, 182, 212, 0.5)" stroke-width="1" />
          <line x1="44" y1="47" x2="56" y2="47" stroke="rgba(6, 182, 212, 0.5)" stroke-width="1" />
          <circle cx="50" cy="47" r="4" stroke="#06b6d4" stroke-width="1" fill="none" />
          <circle cx="50" cy="47" r="1.5" fill="#06b6d4" />
          <path d="M47 22 L 53 22 L 52 30 L 48 30 Z" fill="#06b6d4" />
          <circle cx="50" cy="20" r="2" fill="#06b6d4" />
          <path d="M45 25 Q 50 23 55 25" stroke="#06b6d4" stroke-width="1.5" fill="none" />
          <text x="50" y="80" fill="#ffffff" font-size="8" font-family="sans-serif" font-weight="bold" text-anchor="middle">DRDO PXE</text>
          <text x="50" y="90" fill="#06b6d4" font-size="6" font-family="sans-serif" font-weight="bold" text-anchor="middle">BALASORE</text>
        </svg>
      `;
      const svgBlob = new Blob([svgString], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = 150;
        canvas.height = 150;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const base64Png = canvas.toDataURL("image/png");
          URL.revokeObjectURL(url);
          resolve(base64Png);
        } else {
          URL.revokeObjectURL(url);
          resolve(null);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });
  };

  const generateTXTContent = (historyData) => {
    if (!historyData || historyData.length === 0) return "";
    const headers = ["Timestamp", ...config.parameters.map(p => `${p.name} (${p.unit})`)];
    const colWidths = headers.map(h => h.length);

    const rows = historyData.map(pkt => {
      const timeStr = new Date(pkt.timestamp).toISOString().replace("T", " ").substring(0, 19);
      const rowVals = [timeStr];
      config.parameters.forEach(p => {
        const val = pkt.values[p.name];
        const valStr = val !== undefined && val !== null ? Number(val).toFixed(2) : "N/A";
        rowVals.push(valStr);
      });

      for (let i = 0; i < rowVals.length; i++) {
        colWidths[i] = Math.max(colWidths[i], rowVals[i].length);
      }
      return rowVals;
    });

    const lineDivider = colWidths.map(w => "-".repeat(w)).join("-+-");
    const borderLine = "=" + "=".repeat(colWidths.reduce((a, b) => a + b, 0) + (colWidths.length - 1) * 3) + "=";

    const output = [];
    output.push(borderLine);
    output.push("  DRDO PXE - PROOF & EXPERIMENTAL ESTABLISHMENT, CHANDIPUR");
    output.push("  UPPER AIR SOUNDING SYSTEM (UASS) - TELEMETRY DATA REPORT");
    output.push(borderLine);
    output.push(`  Exported On  : ${new Date().toLocaleString()}`);
    output.push(`  Total Records: ${historyData.length} records`);
    output.push(borderLine);

    const headerStr = headers.map((h, i) => h.padEnd(colWidths[i])).join(" | ");
    output.push(" " + headerStr + " ");
    output.push("-" + lineDivider + "-");

    rows.forEach(r => {
      const rowStr = r.map((val, i) => val.padEnd(colWidths[i])).join(" | ");
      output.push(" " + rowStr + " ");
    });

    output.push(borderLine);
    return output.join("\n");
  };

  const generateFrameConfigTXT = (cfg) => {
    const headers = ["Parameter Name", "Data Type", "Unit", "Scale", "Offset", "Mode"];
    const colWidths = headers.map(h => h.length);

    const rows = cfg.parameters.map(p => {
      const r = [
        p.name,
        p.dataType,
        p.unit || "-",
        p.scale !== undefined ? String(p.scale) : "1",
        p.offset !== undefined ? String(p.offset) : "0",
        p.mode || "both"
      ];
      for (let i = 0; i < r.length; i++) {
        colWidths[i] = Math.max(colWidths[i], r[i].length);
      }
      return r;
    });

    const lineDivider = colWidths.map(w => "-".repeat(w)).join("-+-");
    const borderLine = "=" + "=".repeat(colWidths.reduce((a, b) => a + b, 0) + (colWidths.length - 1) * 3) + "=";

    const output = [];
    output.push(borderLine);
    output.push("  DRDO PXE - PROOF & EXPERIMENTAL ESTABLISHMENT, CHANDIPUR");
    output.push("  UPPER AIR SOUNDING SYSTEM (UASS) - FRAME STRUCTURE CONFIGURATION REPORT");
    output.push(borderLine);
    output.push(`  Exported On  : ${new Date().toLocaleString()}`);
    output.push(`  Sync Header  : ${cfg.syncHeader}`);
    output.push(`  Checksum Type: ${cfg.checksumType}`);
    output.push(`  Byte Order   : ${cfg.byteOrder}`);
    output.push(borderLine);

    const headerStr = headers.map((h, i) => h.padEnd(colWidths[i])).join(" | ");
    output.push(" " + headerStr + " ");
    output.push("-" + lineDivider + "-");

    rows.forEach(r => {
      const rowStr = r.map((val, i) => val.padEnd(colWidths[i])).join(" | ");
      output.push(" " + rowStr + " ");
    });

    output.push(borderLine);
    return output.join("\n");
  };

  const generateCSVContent = (historyData) => {
    if (!historyData || historyData.length === 0) return "";
    const headers = ["Timestamp", ...config.parameters.map(p => p.name)];
    const rows = [headers.join(",")];

    historyData.forEach(pkt => {
      const timeStr = new Date(pkt.timestamp).toISOString();
      const line = [timeStr];
      config.parameters.forEach(p => {
        const val = pkt.values[p.name];
        line.push(val !== undefined && val !== null ? val : "");
      });
      rows.push(line.join(","));
    });

    return rows.join("\n");
  };

  const exportTelemetryAsCSV = (historyData) => {
    if (!historyData || historyData.length === 0) return;
    const headers = ["Timestamp", ...config.parameters.map(p => p.name)];
    const rows = [];

    rows.push(`# DRDO PXE - PROOF & EXPERIMENTAL ESTABLISHMENT`);
    rows.push(`# UPPER AIR SOUNDING SYSTEM (UASS) - TELEMETRY DATA`);
    rows.push(`# Export Date: ${new Date().toLocaleString()}`);
    rows.push(`# Total Records: ${historyData.length}`);
    rows.push(`# ----------------------------------------`);
    rows.push(headers.join(","));

    historyData.forEach(pkt => {
      const timeStr = new Date(pkt.timestamp).toISOString();
      const line = [timeStr];
      config.parameters.forEach(p => {
        const val = pkt.values[p.name];
        line.push(val !== undefined && val !== null ? val : "");
      });
      rows.push(line.join(","));
    });

    const csvContent = rows.join("\n");
    downloadTextFile(csvContent, "uass_telemetry_data.csv", "text/csv");
  };

  const exportFrameConfigAsCSV = (cfg) => {
    const rows = [];
    rows.push(`# DRDO PXE - PROOF & EXPERIMENTAL ESTABLISHMENT`);
    rows.push(`# UPPER AIR SOUNDING SYSTEM (UASS) - FRAME STRUCTURE CONFIGURATION`);
    rows.push(`# Export Date: ${new Date().toLocaleString()}`);
    rows.push(`# Sync Header: ${cfg.syncHeader} | Checksum: ${cfg.checksumType} | Byte Order: ${cfg.byteOrder}`);
    rows.push(`# ----------------------------------------`);
    rows.push("Parameter Name,Data Type,Unit,Scale,Offset,Mode");

    cfg.parameters.forEach(p => {
      const line = [
        p.name,
        p.dataType,
        p.unit || "",
        p.scale !== undefined ? p.scale : 1,
        p.offset !== undefined ? p.offset : 0,
        p.mode || "both"
      ];
      rows.push(line.join(","));
    });

    const csvContent = rows.join("\n");
    downloadTextFile(csvContent, "uass_frame_config.csv", "text/csv");
  };

  const exportTelemetryAsXLSX = async (historyData) => {
    if (!historyData || historyData.length === 0) return;
    try {
      const XLSX = await import("xlsx");
      const headers = ["Timestamp", ...config.parameters.map(p => `${p.name} (${p.unit})`)];
      const dataRows = historyData.map(pkt => {
        const timeStr = new Date(pkt.timestamp).toISOString().replace("T", " ").substring(0, 19);
        const row = [timeStr];
        config.parameters.forEach(p => {
          const val = pkt.values[p.name];
          row.push(val !== undefined && val !== null ? Number(val) : "");
        });
        return row;
      });

      const wsData = [
        ["DRDO PXE - PROOF & EXPERIMENTAL ESTABLISHMENT, CHANDIPUR"],
        ["UPPER AIR SOUNDING SYSTEM (UASS) - TELEMETRY LOGS"],
        [`Exported on: ${new Date().toLocaleString()} | Total Records: ${historyData.length}`],
        [],
        headers,
        ...dataRows
      ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(wsData);

      ws["!merges"] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: headers.length - 1 } },
        { s: { r: 2, c: 0 }, e: { r: 2, c: headers.length - 1 } }
      ];

      XLSX.utils.book_append_sheet(wb, ws, "Telemetry Logs");
      XLSX.writeFile(wb, "uass_telemetry_logs.xlsx");
    } catch (err) {
      console.error(err);
      addConsoleLog("Failed to export Excel file: " + err.message, "error");
    }
  };

  const exportFrameConfigAsXLSX = async (cfg) => {
    try {
      const XLSX = await import("xlsx");
      const headers = ["Parameter Name", "Data Type", "Unit", "Scale", "Offset", "Mode"];
      const dataRows = cfg.parameters.map(p => [
        p.name,
        p.dataType,
        p.unit || "-",
        p.scale !== undefined ? p.scale : 1,
        p.offset !== undefined ? p.offset : 0,
        p.mode || "both"
      ]);

      const wsData = [
        ["DRDO PXE - PROOF & EXPERIMENTAL ESTABLISHMENT, CHANDIPUR"],
        ["UPPER AIR SOUNDING SYSTEM (UASS) - FRAME STRUCTURE CONFIGURATION"],
        [`Exported on: ${new Date().toLocaleString()}`],
        [`Sync Header: ${cfg.syncHeader} | Checksum: ${cfg.checksumType} | Byte Order: ${cfg.byteOrder}`],
        [],
        headers,
        ...dataRows
      ];

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet(wsData);

      ws["!merges"] = [
        { s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } },
        { s: { r: 1, c: 0 }, e: { r: 1, c: headers.length - 1 } },
        { s: { r: 2, c: 0 }, e: { r: 2, c: headers.length - 1 } },
        { s: { r: 3, c: 0 }, e: { r: 3, c: headers.length - 1 } }
      ];

      XLSX.utils.book_append_sheet(wb, ws, "Frame Config");
      XLSX.writeFile(wb, "uass_frame_config.xlsx");
    } catch (err) {
      console.error(err);
      addConsoleLog("Failed to export Excel file: " + err.message, "error");
    }
  };

  const exportTelemetryAsPDF = async (historyData) => {
    if (!historyData || historyData.length === 0) return;
    addConsoleLog("Generating telemetry PDF report...", "info");
    try {
      const { jsPDF } = await import("jspdf");
      const logoBase64 = await getLogoBase64();

      const doc = new jsPDF({
        orientation: "landscape",
        unit: "mm",
        format: "a4"
      });

      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();

      const drawHeader = (pageNum, totalPages) => {
        doc.setFillColor(9, 14, 26);
        doc.rect(0, 0, pageW, 28, "F");

        if (logoBase64) {
          doc.addImage(logoBase64, "PNG", 10, 3, 22, 22);
        }

        doc.setTextColor(255, 255, 255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(16);
        doc.text("Upper Air Sounding System (UASS)", 38, 10);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(9);
        doc.setTextColor(6, 182, 212);
        doc.text("DRDO - PROOF & EXPERIMENTAL ESTABLISHMENT (PXE), CHANDIPUR", 38, 16);

        doc.setTextColor(154, 165, 177);
        doc.setFontSize(8);
        doc.text(`EXPORT TIME: ${new Date().toLocaleString()}  |  RECORDS: ${historyData.length} packets`, 38, 22);

        doc.setDrawColor(6, 182, 212);
        doc.setLineWidth(1);
        doc.line(0, 28, pageW, 28);

        doc.setTextColor(100, 116, 139);
        doc.setFontSize(8);
        doc.text(`Page ${pageNum} of ${totalPages}`, pageW - 20, pageH - 8, { align: "right" });
        doc.text("CONFIDENTIAL - FOR DEFENSE USE ONLY", 10, pageH - 8);
      };

      const headers = ["Timestamp", ...config.parameters.map(p => `${p.name} (${p.unit})`)];
      const paramColsCount = config.parameters.length;
      const firstColWidth = 36;
      const otherColWidth = (297 - 20 - firstColWidth) / paramColsCount;
      const colWidths = [firstColWidth, ...Array(paramColsCount).fill(otherColWidth)];

      const rowsPerPage = 21;
      const totalPages = Math.ceil(historyData.length / rowsPerPage) || 1;

      for (let pNum = 1; pNum <= totalPages; pNum++) {
        if (pNum > 1) {
          doc.addPage();
        }

        const tableYStart = 35;
        const headerHeight = 14;
        doc.setFillColor(15, 23, 42);
        doc.rect(10, tableYStart, pageW - 20, headerHeight, "F");

        doc.setTextColor(255, 255, 255);

        let currentX = 10;
        headers.forEach((h, idx) => {
          const formatted = h.replace(/_/g, " ");
          const parts = formatted.split(" (");
          let lines = [];
          if (parts.length === 2) {
            const name = parts[0];
            const unit = "(" + parts[1];
            const nameLines = doc.splitTextToSize(name, colWidths[idx] - 1.5);
            lines = [...nameLines, unit];
          } else {
            lines = doc.splitTextToSize(formatted, colWidths[idx] - 1.5);
          }

          const fontSizePt = 6.5;
          doc.setFontSize(fontSizePt);

          const lineHeightMm = fontSizePt * 0.3527 * 1.25;
          const totalTextHeightMm = lines.length * lineHeightMm;
          const startY = tableYStart + (headerHeight - totalTextHeightMm) / 2 + (fontSizePt * 0.3527 * 0.95);

          lines.forEach((line, lIdx) => {
            if (parts.length === 2 && lIdx === lines.length - 1) {
              doc.setFont("helvetica", "normal");
            } else {
              doc.setFont("helvetica", "bold");
            }
            doc.text(line, currentX + colWidths[idx] / 2, startY + lIdx * lineHeightMm, {
              align: "center"
            });
          });

          currentX += colWidths[idx];
        });

        const startIdx = (pNum - 1) * rowsPerPage;
        const endIdx = Math.min(startIdx + rowsPerPage, historyData.length);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);

        let rowY = tableYStart + headerHeight;
        for (let rIdx = startIdx; rIdx < endIdx; rIdx++) {
          const pkt = historyData[rIdx];

          if (rIdx % 2 === 0) {
            doc.setFillColor(248, 250, 252);
          } else {
            doc.setFillColor(255, 255, 255);
          }
          doc.rect(10, rowY, pageW - 20, 7, "F");

          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.1);
          doc.line(10, rowY + 7, pageW - 10, rowY + 7);

          const timeStr = new Date(pkt.timestamp).toISOString().replace("T", " ").substring(0, 19);

          doc.setTextColor(15, 23, 42);
          doc.text(timeStr, 10 + colWidths[0] / 2, rowY + 4.5, { align: "center" });

          let cellX = 10 + colWidths[0];
          config.parameters.forEach((p, pIdx) => {
            const val = pkt.values[p.name];
            const valStr = val !== undefined && val !== null ? Number(val).toFixed(2) : "-";
            doc.text(valStr, cellX + colWidths[pIdx + 1] / 2, rowY + 4.5, { align: "center" });
            cellX += colWidths[pIdx + 1];
          });

          rowY += 7;
        }

        doc.setDrawColor(15, 23, 42);
        doc.setLineWidth(0.5);
        doc.rect(10, tableYStart, pageW - 20, (endIdx - startIdx) * 7 + headerHeight);

        drawHeader(pNum, totalPages);
      }

      doc.save("uass_telemetry_report.pdf");
      addConsoleLog("Successfully exported telemetry logs as PDF.", "success");
    } catch (err) {
      console.error(err);
      addConsoleLog("Failed to export PDF: " + err.message, "error");
    }
  };

  const exportFrameConfigAsPDF = async (cfg) => {
    addConsoleLog("Generating frame configuration PDF report...", "info");
    try {
      const { jsPDF } = await import("jspdf");
      const logoBase64 = await getLogoBase64();

      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a4"
      });

      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();

      doc.setFillColor(9, 14, 26);
      doc.rect(0, 0, pageW, 28, "F");

      if (logoBase64) {
        doc.addImage(logoBase64, "PNG", 10, 3, 22, 22);
      }

      doc.setTextColor(255, 255, 255);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.text("Upper Air Sounding System (UASS)", 36, 10);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(6, 182, 212);
      doc.text("DRDO - PROOF & EXPERIMENTAL ESTABLISHMENT (PXE), CHANDIPUR", 36, 15);

      doc.setTextColor(154, 165, 177);
      doc.setFontSize(8);
      doc.text(`FRAME STRUCTURE STRUCTURE CONFIGURATION REPORT  |  ${new Date().toLocaleDateString()}`, 36, 21);

      doc.setDrawColor(6, 182, 212);
      doc.setLineWidth(1);
      doc.line(0, 28, pageW, 28);

      doc.setTextColor(15, 23, 42);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("1. Configuration Summary", 12, 38);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(12, 42, pageW - 24, 22, "FD");

      doc.setFont("helvetica", "bold");
      doc.text("Sync Header Word:", 16, 48);
      doc.text("Checksum Validation:", 16, 54);
      doc.text("Byte Endianness:", 16, 60);

      doc.setFont("helvetica", "normal");
      doc.text(`${cfg.syncHeader} (Hex)`, 55, 48);
      doc.text(`${cfg.checksumType}`, 55, 54);
      doc.text(`${cfg.byteOrder} endian`, 55, 60);

      doc.setFont("helvetica", "bold");
      doc.text("Active Connection Type:", 110, 48);
      doc.text("Baud Rate / IP Port:", 110, 54);
      doc.text("Parameters Configured:", 110, 60);

      doc.setFont("helvetica", "normal");
      doc.text(`${cfg.connection.type.toUpperCase()}`, 155, 48);
      doc.text(`${cfg.connection.type === "serial" ? cfg.connection.serialBaud : cfg.connection.networkPort}`, 155, 54);
      doc.text(`${cfg.parameters.length} channels`, 155, 60);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("2. Telemetry Parameters Map", 12, 74);

      const tableYStart = 78;
      const colWidths = [45, 25, 20, 20, 20, 30];
      const headers = ["Parameter Name", "Data Type", "Unit", "Scale", "Offset", "Mode"];

      doc.setFillColor(15, 23, 42);
      doc.rect(12, tableYStart, pageW - 24, 8, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(255, 255, 255);
      let startX = 12;
      headers.forEach((h, idx) => {
        doc.text(h, startX + colWidths[idx] / 2, tableYStart + 5.5, { align: "center" });
        startX += colWidths[idx];
      });

      let rowY = tableYStart + 8;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);

      cfg.parameters.forEach((p, idx) => {
        if (idx % 2 === 0) {
          doc.setFillColor(248, 250, 252);
        } else {
          doc.setFillColor(255, 255, 255);
        }
        doc.rect(12, rowY, pageW - 24, 7, "F");

        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(12, rowY + 7, pageW - 12, rowY + 7);

        const rData = [
          p.name,
          p.dataType,
          p.unit || "-",
          p.scale !== undefined ? String(p.scale) : "1",
          p.offset !== undefined ? String(p.offset) : "0",
          p.mode || "both"
        ];

        let cellX = 12;
        rData.forEach((val, cIdx) => {
          doc.text(val, cellX + colWidths[cIdx] / 2, rowY + 4.5, { align: "center" });
          cellX += colWidths[cIdx];
        });

        rowY += 7;
      });

      doc.setDrawColor(15, 23, 42);
      doc.setLineWidth(0.5);
      doc.rect(12, tableYStart, pageW - 24, cfg.parameters.length * 7 + 8);

      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8);
      doc.text("CONFIDENTIAL - FOR DEFENSE USE ONLY", 12, pageH - 12);
      doc.text("Page 1 of 1", pageW - 12, pageH - 12, { align: "right" });

      doc.save("uass_frame_config_report.pdf");
      addConsoleLog("Successfully exported frame configuration layout as PDF.", "success");
    } catch (err) {
      console.error(err);
      addConsoleLog("Failed to export frame config PDF: " + err.message, "error");
    }
  };

  const downloadTextFile = (content, filename, contentType) => {
    const blob = new Blob([content], { type: contentType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Frame Editor utilities (local edits)
  const updateLocalConnectionField = (field, value) => {
    setLocalConfig(prev => ({
      ...prev,
      connection: {
        ...prev.connection,
        [field]: value
      }
    }));
  };

  const updateLocalField = (field, value) => {
    setLocalConfig(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const handleUpdateParam = (index, field, value) => {
    setLocalConfig(prev => {
      const newParams = [...prev.parameters];
      newParams[index] = {
        ...newParams[index],
        [field]: field === "scale" || field === "offset" ? parseFloat(value) || 0 : value
      };
      return {
        ...prev,
        parameters: newParams
      };
    });
  };

  const handleAddParam = () => {
    setLocalConfig(prev => ({
      ...prev,
      parameters: [
        ...prev.parameters,
        {
          name: `Param_${prev.parameters.length + 1}`,
          dataType: "float32",
          unit: "",
          scale: 1,
          offset: 0,
          mode: "both"
        }
      ]
    }));
  };

  const handleRemoveParam = (index) => {
    setLocalConfig(prev => ({
      ...prev,
      parameters: prev.parameters.filter((_, i) => i !== index)
    }));
  };

  const handleMoveParam = (index, direction) => {
    setLocalConfig(prev => {
      const newParams = [...prev.parameters];
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= newParams.length) return prev;

      // Swap
      const temp = newParams[index];
      newParams[index] = newParams[targetIndex];
      newParams[targetIndex] = temp;

      return {
        ...prev,
        parameters: newParams
      };
    });
  };

  // High performance Canvas line drawer
  const drawChart = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Handle high DPI screens
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    // Clear background
    ctx.fillStyle = "#121826";
    ctx.fillRect(0, 0, width, height);

    const history = dataHistoryRef.current;
    if (history.length < 2) {
      // Draw placeholder text
      ctx.fillStyle = "#64748b";
      ctx.font = "14px 'Inter'";
      ctx.textAlign = "center";
      ctx.fillText("Waiting for live telemetry stream data...", width / 2, height / 2);
      return;
    }

    // Identify active parameters to plot
    const activeParams = configRef.current.parameters.filter(p =>
      (p.mode === "both" || p.mode === "plot") && selectedPlotParamsRef.current[p.name]
    );

    if (activeParams.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "14px 'Inter'";
      ctx.textAlign = "center";
      ctx.fillText("Select parameters below to plot them in real-time", width / 2, height / 2);
      return;
    }

    // Grid Padding
    const padding = { top: 30, right: 30, bottom: 40, left: 60 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;

    // Draw Grid Lines (dotted grid)
    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    // Vertical grid lines
    const gridCols = 5;
    for (let i = 0; i <= gridCols; i++) {
      const x = padding.left + (plotWidth / gridCols) * i;
      ctx.beginPath();
      ctx.moveTo(x, padding.top);
      ctx.lineTo(x, height - padding.bottom);
      ctx.stroke();
    }

    // Horizontal grid lines
    const gridRows = 5;
    for (let i = 0; i <= gridRows; i++) {
      const y = padding.top + (plotHeight / gridRows) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();
    }
    ctx.setLineDash([]); // Reset line dash

    // 1. Calculate combined global min and max to auto-scale Y-axis
    let globalMin = Infinity;
    let globalMax = -Infinity;

    history.forEach(packet => {
      activeParams.forEach(p => {
        const val = packet.values[p.name];
        if (val !== undefined) {
          if (val < globalMin) globalMin = val;
          if (val > globalMax) globalMax = val;
        }
      });
    });

    // Fallbacks if data values are flat
    if (globalMin === globalMax) {
      globalMin -= 5;
      globalMax += 5;
    }
    if (globalMin === Infinity) {
      globalMin = 0;
      globalMax = 100;
    }

    // Pad limits slightly
    const range = globalMax - globalMin;
    const pad = range * 0.1 || 1.0;
    const yMin = globalMin - pad;
    const yMax = globalMax + pad;

    // Draw Y-axis labels
    ctx.fillStyle = "#94a3b8";
    ctx.font = "10px 'JetBrains Mono'";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let i = 0; i <= gridRows; i++) {
      const yVal = yMax - ((yMax - yMin) / gridRows) * i;
      const y = padding.top + (plotHeight / gridRows) * i;
      ctx.fillText(yVal.toFixed(2), padding.left - 10, y);
    }

    // Draw X-axis timestamps (time duration elapsed)
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    // Draw elapsed time markers (seconds ago)
    const labelSpacing = Math.ceil(history.length / 5);
    for (let i = 0; i < history.length; i += labelSpacing) {
      const x = padding.left + (plotWidth / (history.length - 1)) * i;
      const elapsed = Math.round((history[i].timestamp - history[history.length - 1].timestamp) / 1000);
      ctx.fillText(`${elapsed}s`, x, height - padding.bottom + 10);
    }

    // 2. Draw lines for each parameter
    activeParams.forEach((p) => {
      const color = getParamColor(p.name);
      ctx.strokeStyle = color.hex;
      ctx.lineWidth = 2.5;

      ctx.beginPath();
      let firstPoint = true;

      history.forEach((packet, idx) => {
        const val = packet.values[p.name];
        if (val === undefined) return;

        const x = padding.left + (plotWidth / (history.length - 1)) * idx;
        const y = padding.top + plotHeight * (1 - (val - yMin) / (yMax - yMin));

        if (firstPoint) {
          ctx.moveTo(x, y);
          firstPoint = false;
        } else {
          ctx.lineTo(x, y);
        }
      });
      ctx.stroke();

      // Draw subtle glowing drop gradient below lines
      ctx.lineTo(padding.left + plotWidth, height - padding.bottom);
      ctx.lineTo(padding.left, height - padding.bottom);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, padding.top, 0, height - padding.bottom);
      grad.addColorStop(0, `rgba(${color.rgb}, 0.15)`);
      grad.addColorStop(1, `rgba(${color.rgb}, 0.0)`);
      ctx.fillStyle = grad;
      ctx.fill();

      // Highlight most recent data point with a glowing dot
      const lastVal = history[history.length - 1].values[p.name];
      if (lastVal !== undefined) {
        const lastX = padding.left + plotWidth;
        const lastY = padding.top + plotHeight * (1 - (lastVal - yMin) / (yMax - yMin));

        ctx.beginPath();
        ctx.arc(lastX, lastY, 5, 0, 2 * Math.PI);
        ctx.fillStyle = color.hex;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(lastX, lastY, 10, 0, 2 * Math.PI);
        ctx.strokeStyle = `rgba(${color.rgb}, 0.4)`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });

    // Draw main frame border
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.strokeRect(padding.left, padding.top, plotWidth, plotHeight);
  };

  // Re-render chart on configuration changes or plot selection updates
  useEffect(() => {
    drawChart();
  }, [selectedPlotParams, config]);

  // High performance custom analysis chart drawer
  const drawAnalysisChart = () => {
    const canvas = analysisCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    // Clear background
    ctx.fillStyle = "#121826";
    ctx.fillRect(0, 0, width, height);

    const fullHistory = dataHistoryRef.current;
    const limit = analysisDataLimitRef.current;
    const history = fullHistory.slice(-limit);

    if (history.length < 2) {
      ctx.fillStyle = "#64748b";
      ctx.font = "14px 'Inter'";
      ctx.textAlign = "center";
      ctx.fillText("Waiting for live telemetry stream data...", width / 2, height / 2);
      return;
    }

    const activeParams = configRef.current.parameters.filter(p =>
      (p.mode === "both" || p.mode === "plot") && selectedAnalysisParamsRef.current[p.name]
    );

    if (activeParams.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "14px 'Inter'";
      ctx.textAlign = "center";
      ctx.fillText("Select parameters from the sidebar to visualize them", width / 2, height / 2);
      return;
    }

    const padding = { top: 30, right: 30, bottom: 40, left: 60 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;

    // Draw Grid Lines
    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    const gridCols = 5;
    for (let i = 0; i <= gridCols; i++) {
      const x = padding.left + (plotWidth / gridCols) * i;
      ctx.beginPath();
      ctx.moveTo(x, padding.top);
      ctx.lineTo(x, height - padding.bottom);
      ctx.stroke();
    }

    const gridRows = 5;
    for (let i = 0; i <= gridRows; i++) {
      const y = padding.top + (plotHeight / gridRows) * i;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(width - padding.right, y);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    const isNormalized = yAxisModeRef.current === "normalized";
    const type = chartTypeRef.current;

    // Calculate min/max limits
    const paramLimits = {};
    let globalMin = Infinity;
    let globalMax = -Infinity;

    activeParams.forEach(p => {
      let pMin = Infinity;
      let pMax = -Infinity;
      history.forEach(packet => {
        const val = packet.values[p.name];
        if (val !== undefined) {
          if (val < pMin) pMin = val;
          if (val > pMax) pMax = val;
          if (val < globalMin) globalMin = val;
          if (val > globalMax) globalMax = val;
        }
      });

      if (pMin === pMax) {
        pMin -= 5;
        pMax += 5;
      }
      if (pMin === Infinity) {
        pMin = 0;
        pMax = 100;
      }
      
      const pRange = pMax - pMin;
      const pPad = pRange * 0.1 || 1.0;
      paramLimits[p.name] = { min: pMin - pPad, max: pMax + pPad };
    });

    if (globalMin === globalMax) {
      globalMin -= 5;
      globalMax += 5;
    }
    if (globalMin === Infinity) {
      globalMin = 0;
      globalMax = 100;
    }
    const globalRange = globalMax - globalMin;
    const globalPad = globalRange * 0.1 || 1.0;
    const globalYMin = globalMin - globalPad;
    const globalYMax = globalMax + globalPad;

    // Y Axis Labels
    ctx.fillStyle = "#94a3b8";
    ctx.font = "10px 'JetBrains Mono'";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let i = 0; i <= gridRows; i++) {
      const y = padding.top + (plotHeight / gridRows) * i;
      if (isNormalized) {
        const percentage = 100 - (100 / gridRows) * i;
        ctx.fillText(`${percentage}%`, padding.left - 10, y);
      } else {
        const yVal = globalYMax - ((globalYMax - globalYMin) / gridRows) * i;
        ctx.fillText(yVal.toFixed(1), padding.left - 10, y);
      }
    }

    // X Axis Labels
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const labelSpacing = Math.max(1, Math.ceil(history.length / 5));
    for (let i = 0; i < history.length; i += labelSpacing) {
      const x = padding.left + (plotWidth / (history.length - 1)) * i;
      const elapsed = Math.round((history[i].timestamp - history[history.length - 1].timestamp) / 1000);
      ctx.fillText(`${elapsed}s`, x, height - padding.bottom + 10);
    }

    // Drawing shapes based on format
    if (type === "bar") {
      const numPackets = history.length;
      const groupWidth = plotWidth / numPackets;
      const barPadding = 1.5;
      const activeCount = activeParams.length;

      history.forEach((packet, idx) => {
        const groupX = padding.left + groupWidth * idx;
        
        activeParams.forEach((p, pIdx) => {
          const val = packet.values[p.name];
          if (val === undefined) return;

          const limitInfo = isNormalized ? paramLimits[p.name] : { min: globalYMin, max: globalYMax };
          const minL = limitInfo.min;
          const maxL = limitInfo.max;

          const normalizedHeight = Math.max(0, Math.min(plotHeight, plotHeight * ((val - minL) / (maxL - minL))));
          const barWidth = Math.max(1.5, (groupWidth - barPadding * 2) / activeCount);
          const barX = groupX + barPadding + barWidth * pIdx;
          const barY = height - padding.bottom - normalizedHeight;

          const color = getParamColor(p.name);
          ctx.fillStyle = `rgba(${color.rgb}, 0.85)`;
          ctx.fillRect(barX, barY, barWidth - 0.5, normalizedHeight);
        });
      });
    } else {
      activeParams.forEach((p) => {
        const color = getParamColor(p.name);
        const limitInfo = isNormalized ? paramLimits[p.name] : { min: globalYMin, max: globalYMax };
        const minL = limitInfo.min;
        const maxL = limitInfo.max;

        if (type === "line" || type === "area") {
          ctx.strokeStyle = color.hex;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          let firstPoint = true;

          history.forEach((packet, idx) => {
            const val = packet.values[p.name];
            if (val === undefined) return;

            const x = padding.left + (plotWidth / (history.length - 1)) * idx;
            const y = padding.top + plotHeight * (1 - (val - minL) / (maxL - minL));

            if (firstPoint) {
              ctx.moveTo(x, y);
              firstPoint = false;
            } else {
              ctx.lineTo(x, y);
            }
          });
          ctx.stroke();

          if (type === "area") {
            ctx.lineTo(padding.left + plotWidth, height - padding.bottom);
            ctx.lineTo(padding.left, height - padding.bottom);
            ctx.closePath();

            const grad = ctx.createLinearGradient(0, padding.top, 0, height - padding.bottom);
            grad.addColorStop(0, `rgba(${color.rgb}, 0.15)`);
            grad.addColorStop(1, `rgba(${color.rgb}, 0.0)`);
            ctx.fillStyle = grad;
            ctx.fill();
          }
        } else if (type === "scatter") {
          history.forEach((packet, idx) => {
            const val = packet.values[p.name];
            if (val === undefined) return;

            const x = padding.left + (plotWidth / (history.length - 1)) * idx;
            const y = padding.top + plotHeight * (1 - (val - minL) / (maxL - minL));

            ctx.beginPath();
            ctx.arc(x, y, 4, 0, 2 * Math.PI);
            ctx.fillStyle = color.hex;
            ctx.fill();

            ctx.beginPath();
            ctx.arc(x, y, 7, 0, 2 * Math.PI);
            ctx.strokeStyle = `rgba(${color.rgb}, 0.25)`;
            ctx.lineWidth = 1;
            ctx.stroke();
          });
        }

        if (type === "line" || type === "area") {
          const lastVal = history[history.length - 1].values[p.name];
          if (lastVal !== undefined) {
            const lastX = padding.left + plotWidth;
            const lastY = padding.top + plotHeight * (1 - (lastVal - minL) / (maxL - minL));

            ctx.beginPath();
            ctx.arc(lastX, lastY, 5, 0, 2 * Math.PI);
            ctx.fillStyle = color.hex;
            ctx.fill();

            ctx.beginPath();
            ctx.arc(lastX, lastY, 10, 0, 2 * Math.PI);
            ctx.strokeStyle = `rgba(${color.rgb}, 0.4)`;
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
      });
    }

    // Border
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.strokeRect(padding.left, padding.top, plotWidth, plotHeight);
  };

  useEffect(() => {
    drawAnalysisChart();
  }, [selectedAnalysisParams, chartType, yAxisMode, analysisDataLimit, config]);

  // Canvas drawing functions for DRDO soundings visualizations
  const drawProfileDiagram = () => {
    const canvas = profileCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    // Background
    ctx.fillStyle = "#121826";
    ctx.fillRect(0, 0, width, height);

    const history = fullFlightHistoryRef.current;
    if (history.length < 1) {
      ctx.fillStyle = "#64748b";
      ctx.font = "14px 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Waiting for telemetry data...", width / 2, height / 2);
      return;
    }

    const padding = { top: 30, right: 30, bottom: 40, left: 60 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;

    const minTemp = -80;
    const maxTemp = 40;
    const maxAltKm = 30;

    const getX = (t) => padding.left + ((t - minTemp) / (maxTemp - minTemp)) * plotWidth;
    const getY = (alt) => padding.top + plotHeight - (alt / (maxAltKm * 1000)) * plotHeight;

    // Draw grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    // Temp lines (vertical)
    for (let t = -80; t <= 40; t += 20) {
      const x = getX(t);
      ctx.beginPath();
      ctx.moveTo(x, padding.top);
      ctx.lineTo(x, padding.top + plotHeight);
      ctx.stroke();
      
      ctx.setLineDash([]);
      ctx.fillStyle = "#64748b";
      ctx.font = "10px 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${t}°C`, x, padding.top + plotHeight + 15);
      ctx.setLineDash([4, 4]);
    }

    // Altitude lines (horizontal)
    for (let alt = 0; alt <= 30; alt += 5) {
      const y = getY(alt * 1000);
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + plotWidth, y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "#64748b";
      ctx.font = "10px 'Inter', sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(`${alt} km`, padding.left - 10, y);
      ctx.setLineDash([4, 4]);
    }
    ctx.setLineDash([]);

    // Draw 0°C highlight vertical axis line
    const xZero = getX(0);
    ctx.strokeStyle = "rgba(239, 68, 68, 0.25)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xZero, padding.top);
    ctx.lineTo(xZero, padding.top + plotHeight);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.lineWidth = 1;
    ctx.strokeRect(padding.left, padding.top, plotWidth, plotHeight);

    // Plot lines
    ctx.lineWidth = 2.0;

    // Dry Temp
    ctx.strokeStyle = "#ef4444";
    ctx.beginPath();
    let firstDry = true;
    history.forEach((pkt) => {
      const dryVal = pkt.values["Dry_Bulb_Temp"];
      const pVal = pkt.values["Pressure_hPa"] || pkt.values["Pressure_IMU"] || 1013.25;
      const calculatedAlt = -8000.0 * Math.log(Math.max(1, pVal) / 1013.25);
      
      if (dryVal !== undefined && dryVal !== null) {
        const x = getX(dryVal);
        const y = getY(calculatedAlt);
        if (x >= padding.left && x <= padding.left + plotWidth && y >= padding.top && y <= padding.top + plotHeight) {
          if (firstDry) {
            ctx.moveTo(x, y);
            firstDry = false;
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
    });
    ctx.stroke();

    // Wet Temp
    ctx.strokeStyle = "#3b82f6";
    ctx.beginPath();
    let firstWet = true;
    history.forEach((pkt) => {
      const wetVal = pkt.values["Wet_Bulb_Temp"];
      const pVal = pkt.values["Pressure_hPa"] || pkt.values["Pressure_IMU"] || 1013.25;
      const calculatedAlt = -8000.0 * Math.log(Math.max(1, pVal) / 1013.25);
      
      if (wetVal !== undefined && wetVal !== null) {
        const x = getX(wetVal);
        const y = getY(calculatedAlt);
        if (x >= padding.left && x <= padding.left + plotWidth && y >= padding.top && y <= padding.top + plotHeight) {
          if (firstWet) {
            ctx.moveTo(x, y);
            firstWet = false;
          } else {
            ctx.lineTo(x, y);
          }
        }
      }
    });
    ctx.stroke();

    // Legends
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(padding.left + 20, padding.top + 15, 12, 6);
    ctx.fillStyle = "#fff";
    ctx.font = "10px 'Inter', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Dry Temp (°C)", padding.left + 38, padding.top + 18);

    ctx.fillStyle = "#3b82f6";
    ctx.fillRect(padding.left + 150, padding.top + 15, 12, 6);
    ctx.fillStyle = "#fff";
    ctx.fillText("Wet Temp (°C)", padding.left + 168, padding.top + 18);
  };

  const drawAltitudeDiagram = () => {
    const canvas = altitudeCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    ctx.fillStyle = "#121826";
    ctx.fillRect(0, 0, width, height);

    const history = fullFlightHistoryRef.current;
    if (history.length < 1) {
      ctx.fillStyle = "#64748b";
      ctx.font = "14px 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Waiting for telemetry data...", width / 2, height / 2);
      return;
    }

    const padding = { top: 30, right: 30, bottom: 40, left: 60 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;

    const maxAlt = 35000;
    const startSec = history[0].values["Time_Inst"] || 0;
    const latestSec = history[history.length - 1].values["Time_Inst"] || startSec;
    const elapsedTotal = Math.max(600, latestSec - startSec);

    const getX = (t) => padding.left + ((t - startSec) / elapsedTotal) * plotWidth;
    const getY = (alt) => padding.top + plotHeight - (alt / maxAlt) * plotHeight;

    // Draw grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    const stepX = Math.round(elapsedTotal / 5);
    for (let t = startSec; t <= latestSec; t += stepX) {
      const x = getX(t);
      ctx.beginPath();
      ctx.moveTo(x, padding.top);
      ctx.lineTo(x, padding.top + plotHeight);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "#64748b";
      ctx.font = "10px 'Inter', sans-serif";
      ctx.textAlign = "center";
      const displaySec = t - startSec;
      const mm = Math.floor(displaySec / 60).toString().padStart(2, '0');
      const ss = (displaySec % 60).toString().padStart(2, '0');
      ctx.fillText(`${mm}:${ss}`, x, padding.top + plotHeight + 15);
      ctx.setLineDash([4, 4]);
    }

    for (let alt = 0; alt <= 35000; alt += 5000) {
      const y = getY(alt);
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + plotWidth, y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "#64748b";
      ctx.font = "10px 'Inter', sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(`${alt} m`, padding.left - 10, y);
      ctx.setLineDash([4, 4]);
    }
    ctx.setLineDash([]);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.lineWidth = 1;
    ctx.strokeRect(padding.left, padding.top, plotWidth, plotHeight);

    ctx.strokeStyle = "var(--accent-cyan)";
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    history.forEach((pkt, idx) => {
      const t = pkt.values["Time_Inst"] || (startSec + idx);
      const pVal = pkt.values["Pressure_hPa"] || pkt.values["Pressure_IMU"] || 1013.25;
      const calculatedAlt = -8000.0 * Math.log(Math.max(1, pVal) / 1013.25);
      
      const x = getX(t);
      const y = getY(calculatedAlt);
      if (idx === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    ctx.fillStyle = "var(--accent-cyan)";
    ctx.fillRect(padding.left + 20, padding.top + 15, 12, 6);
    ctx.fillStyle = "#fff";
    ctx.font = "10px 'Inter', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Altitude Ascent Profile (m)", padding.left + 38, padding.top + 18);
  };

  const drawRawDataDiagram = () => {
    const canvas = rawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);

    const width = rect.width;
    const height = rect.height;

    ctx.fillStyle = "#121826";
    ctx.fillRect(0, 0, width, height);

    const history = fullFlightHistoryRef.current;
    if (history.length < 1) {
      ctx.fillStyle = "#64748b";
      ctx.font = "14px 'Inter', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Waiting for telemetry data...", width / 2, height / 2);
      return;
    }

    const padding = { top: 30, right: 30, bottom: 40, left: 60 };
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;

    const maxPacketSize = 100;
    const startSec = history[0].values["Time_Inst"] || 0;
    const latestSec = history[history.length - 1].values["Time_Inst"] || startSec;
    const elapsedTotal = Math.max(600, latestSec - startSec);

    const getX = (t) => padding.left + ((t - startSec) / elapsedTotal) * plotWidth;
    const getY = (sizeVal) => padding.top + plotHeight - (sizeVal / maxPacketSize) * plotHeight;

    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);

    const stepX = Math.round(elapsedTotal / 5);
    for (let t = startSec; t <= latestSec; t += stepX) {
      const x = getX(t);
      ctx.beginPath();
      ctx.moveTo(x, padding.top);
      ctx.lineTo(x, padding.top + plotHeight);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "#64748b";
      ctx.font = "10px 'Inter', sans-serif";
      ctx.textAlign = "center";
      const displaySec = t - startSec;
      ctx.fillText(`${Math.floor(displaySec / 60)}m ${displaySec % 60}s`, x, padding.top + plotHeight + 15);
      ctx.setLineDash([4, 4]);
    }

    for (let sizeVal = 0; sizeVal <= 100; sizeVal += 20) {
      const y = getY(sizeVal);
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + plotWidth, y);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.fillStyle = "#64748b";
      ctx.font = "10px 'Inter', sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(`${sizeVal} B`, padding.left - 10, y);
      ctx.setLineDash([4, 4]);
    }
    ctx.setLineDash([]);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.lineWidth = 1;
    ctx.strokeRect(padding.left, padding.top, plotWidth, plotHeight);

    history.forEach((pkt, idx) => {
      const t = pkt.values["Time_Inst"] || (startSec + idx);
      const rawBytesLength = pkt.rawBytes ? pkt.rawBytes.length / 2 : 10;
      
      const x = getX(t);
      const y = getY(rawBytesLength);

      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = pkt.isValid ? "var(--accent-green)" : "var(--accent-red)";
      ctx.fill();
    });

    ctx.fillStyle = "var(--accent-green)";
    ctx.beginPath(); ctx.arc(padding.left + 20, padding.top + 18, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.font = "10px 'Inter', sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Valid Packet Size (Bytes)", padding.left + 32, padding.top + 18);

    ctx.fillStyle = "var(--accent-red)";
    ctx.beginPath(); ctx.arc(padding.left + 180, padding.top + 18, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText("Invalid Frame Packet (Failed Checksum)", padding.left + 192, padding.top + 18);
  };

  useEffect(() => {
    if (activeTab === "profile_diagram") {
      drawProfileDiagram();
    } else if (activeTab === "altitude_diagram") {
      drawAltitudeDiagram();
    } else if (activeTab === "raw_data_diagram") {
      drawRawDataDiagram();
    }
  }, [activeTab]);

  // Clean raw hex bytes representation helper
  const renderHexBytes = (rawHex) => {
    if (!rawHex) return null;
    const bytes = [];
    for (let i = 0; i < rawHex.length; i += 2) {
      bytes.push(rawHex.substring(i, i + 2).toUpperCase());
    }

    const { offsets, sync, checksum } = frameBytesInfo;

    return bytes.map((byte, idx) => {
      // Determine what class / color to apply
      let category = "unknown";
      let activeColor = null;
      let paramName = "";

      // 1. Sync byte check
      if (idx < sync) {
        category = "sync";
      }
      // 2. Parameter byte check
      else {
        let isParamByte = false;
        Object.entries(offsets).forEach(([name, off]) => {
          if (idx >= off.start && idx < off.start + off.size) {
            isParamByte = true;
            paramName = name;
            activeColor = getParamColor(name);
          }
        });

        if (isParamByte) {
          category = "param";
        }
        // 3. Checksum byte check
        else if (idx >= sync + frameBytesInfo.params && idx < sync + frameBytesInfo.params + checksum) {
          category = "checksum";
        }
      }

      const isHovered = hoveredParam && hoveredParam === paramName;

      return (
        <span
          key={idx}
          className={`hex-byte-span ${category === 'sync' ? 'header-byte' : ''} ${category === 'param' ? 'param-byte' : ''} ${category === 'checksum' ? 'checksum-byte' : ''} ${isHovered ? 'highlighted' : ''}`}
          style={{
            "--highlight-rgb": activeColor ? activeColor.rgb : "255, 255, 255"
          }}
          onMouseEnter={() => paramName && setHoveredParam(paramName)}
          onMouseLeave={() => setHoveredParam(null)}
          title={paramName ? `${paramName} (Byte ${idx})` : category === "sync" ? `Sync Header (Byte ${idx})` : category === "checksum" ? `Checksum (Byte ${idx})` : `Byte ${idx}`}
        >
          {byte}
        </span>
      );
    });
  };

  // Convert binary status count to friendly duration
  const getElapsedDuration = () => {
    if (!status.startTime) return "00:00:00";
    const elapsedMs = Date.now() - new Date(status.startTime).getTime();
    const secs = Math.floor((elapsedMs / 1000) % 60);
    const mins = Math.floor((elapsedMs / (1000 * 60)) % 60);
    const hours = Math.floor(elapsedMs / (1000 * 60 * 60));
    return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const [activeDuration, setActiveDuration] = useState("00:00:00");
  useEffect(() => {
    let timer;
    if (status.isCapturing) {
      timer = setInterval(() => {
        setActiveDuration(getElapsedDuration());
      }, 1000);
    } else {
      setActiveDuration("00:00:00");
    }
    return () => clearInterval(timer);
  }, [status.isCapturing, status.startTime]);

  // Visual Frame Byte Layout Map
  const renderFrameByteMap = () => {
    const bytes = [];
    const { sync, checksum, offsets } = frameBytesInfo;
    const totalBytes = frameBytesInfo.total;

    for (let i = 0; i < totalBytes; i++) {
      let label = `B${i}`;
      let color = "rgba(255, 255, 255, 0.05)";
      let paramName = "";
      let titleText = `Byte ${i}`;

      if (i < sync) {
        color = "var(--accent-cyan)";
        label = "SYNC";
        titleText = `Sync Word Byte ${i}`;
      } else if (i >= sync && i < sync + frameBytesInfo.params) {
        Object.entries(offsets).forEach(([name, off]) => {
          if (i >= off.start && i < off.start + off.size) {
            const cInfo = getParamColor(name);
            color = cInfo.hex;
            paramName = name;
            label = name.substring(0, 3).toUpperCase();
            titleText = `${name} (Byte ${i})`;
          }
        });
      } else if (i >= sync + frameBytesInfo.params) {
        color = "var(--accent-orange)";
        label = "CHK";
        titleText = `Checksum Verification Byte ${i}`;
      }

      const isHovered = hoveredParam === paramName && paramName;

      bytes.push(
        <div
          key={i}
          title={titleText}
          style={{
            background: color,
            color: "#000",
            fontWeight: "800",
            fontSize: "0.6rem",
            width: "32px",
            height: "32px",
            borderRadius: "4px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 2px 4px rgba(0,0,0,0.2)",
            border: isHovered ? "2px solid #fff" : "1px solid rgba(0,0,0,0.1)",
            cursor: "pointer",
            transition: "all 0.2s"
          }}
          onMouseEnter={() => paramName && setHoveredParam(paramName)}
          onMouseLeave={() => setHoveredParam(null)}
        >
          <span style={{ fontSize: "0.5rem", opacity: 0.8 }}>B{i}</span>
          <span style={{ fontSize: "0.6rem", fontWeight: "700" }}>{label}</span>
        </div>
      );
    }

    return (
      <div style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "6px",
        padding: "16px",
        background: "rgba(18, 24, 38, 0.4)",
        borderRadius: "8px",
        border: "1px solid var(--border-color)",
        marginTop: "16px"
      }}>
        {bytes}
      </div>
    );
  };
  if (!isMounted) {
    return <div style={{ minHeight: "100vh", background: "#0b0f17" }} />;
  }
  if (!isAuthenticated) {
    return (
      <div className="login-wrapper" style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "radial-gradient(circle at center, #0f172a 0%, #020617 100%)",
        position: "relative",
        overflow: "hidden",
        fontFamily: "var(--font-sans)",
        color: "var(--text-primary)"
      }}>
        {/* Decorative Grid Lines / Nodes background */}
        <div style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundImage: `linear-gradient(rgba(0, 207, 255, 0.03) 1px, transparent 1px),
                            linear-gradient(90deg, rgba(0, 207, 255, 0.03) 1px, transparent 1px)`,
          backgroundSize: "40px 40px",
          backgroundPosition: "center"
        }} />

        {/* Glow Spheres */}
        <div style={{
          position: "absolute",
          top: "10%",
          left: "15%",
          width: "350px",
          height: "350px",
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(0, 207, 255, 0.05) 0%, transparent 70%)",
          filter: "blur(40px)"
        }} />
        <div style={{
          position: "absolute",
          bottom: "10%",
          right: "15%",
          width: "350px",
          height: "350px",
          borderRadius: "50%",
          background: "radial-gradient(circle, rgba(59, 130, 246, 0.05) 0%, transparent 70%)",
          filter: "blur(40px)"
        }} />

        {/* Login Form Card */}
        <div className="glass-card animate-fade-in" style={{
          position: "relative",
          width: "100%",
          maxWidth: "420px",
          padding: "36px",
          background: "rgba(18, 24, 38, 0.75)",
          border: "1px solid rgba(0, 207, 255, 0.15)",
          borderRadius: "16px",
          boxShadow: "0 20px 40px -15px rgba(0, 0, 0, 0.7), 0 0 25px rgba(0, 207, 255, 0.05)",
          display: "flex",
          flexDirection: "column",
          gap: "24px",
          zIndex: 10
        }}>
          {/* Logo & Header */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: "10px" }}>
            <div style={{
              background: "rgba(0, 207, 255, 0.06)",
              border: "1px solid rgba(0, 207, 255, 0.2)",
              borderRadius: "12px",
              padding: "10px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center"
            }}>
              <DrdoPxeLogo size={42} />
            </div>
            <div style={{ marginTop: "8px" }}>
              <div style={{ fontSize: "0.65rem", fontWeight: "800", color: "var(--accent-cyan)", letterSpacing: "0.15em", textTransform: "uppercase" }}>DRDO PXE • BALASORE</div>
              <h2 style={{ fontSize: "1.25rem", fontWeight: "800", color: "#fff", marginTop: "4px" }}>UASS Ground Station</h2>
              <p style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginTop: "2px" }}>Operator Authentication Portal</p>
            </div>
          </div>

          <form onSubmit={handleLogin} style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
            {loginError && (
              <div style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 14px",
                background: "rgba(239, 68, 68, 0.1)",
                border: "1px solid rgba(239, 68, 68, 0.2)",
                borderRadius: "6px",
                color: "var(--accent-red)",
                fontSize: "0.72rem",
                fontWeight: "500"
              }}>
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                <span>{loginError}</span>
              </div>
            )}

            <div className="form-group" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "0.7rem", fontWeight: "700", color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.05em" }}>OPERATOR ID (EMAIL)</label>
              <div style={{ position: "relative" }}>
                <input
                  type="email"
                  required
                  placeholder="operator@drdo.res.in"
                  className="input-field"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  style={{ width: "100%", padding: "10px 12px", background: "rgba(11, 15, 23, 0.7)", fontSize: "0.82rem" }}
                />
              </div>
            </div>

            <div className="form-group" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label style={{ fontSize: "0.7rem", fontWeight: "700", color: "var(--text-secondary)", textTransform: "uppercase", letterSpacing: "0.05em" }}>PASSKEY</label>
              <div style={{ position: "relative" }}>
                <input
                  type="password"
                  required
                  placeholder="••••••••••••"
                  className="input-field"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  style={{ width: "100%", padding: "10px 12px", background: "rgba(11, 15, 23, 0.7)", fontSize: "0.82rem" }}
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{
                width: "100%",
                padding: "11px",
                fontSize: "0.8rem",
                fontWeight: "700",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                background: "linear-gradient(135deg, var(--accent-cyan), var(--accent-blue))",
                border: "none",
                borderRadius: "6px",
                color: "#000",
                cursor: "pointer",
                boxShadow: "0 4px 15px rgba(0, 207, 255, 0.15)",
                marginTop: "6px",
                transition: "var(--transition-smooth)"
              }}
            >
              <Shield size={14} /> AUTHORIZE TERMINAL ACCESS
            </button>
          </form>

          {/* Operator Demo Notice Badge */}
          <div style={{
            background: "rgba(0, 207, 255, 0.03)",
            border: "1px solid rgba(0, 207, 255, 0.08)",
            borderRadius: "8px",
            padding: "10px 14px",
            fontSize: "0.68rem",
            color: "var(--text-secondary)",
            textAlign: "center",
            lineHeight: "1.4"
          }}>
            <div style={{ color: "var(--accent-cyan)", fontWeight: "700", marginBottom: "2px" }}>OPERATOR NOTICE</div>
            Standard operator terminal credentials are required:
            <div style={{ fontFamily: "var(--font-mono)", color: "#fff", marginTop: "4px" }}>
              ID: admin@drdo.res.in<br />PASS: admin123
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-container" style={{ flexDirection: "column" }}>
      {/* Top Header Bar */}
      <header style={{
        height: "50px",
        background: "#090e1a",
        borderBottom: "1px solid var(--border-color)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 20px",
        flexShrink: 0
      }}>
        {/* Left title */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <div className="drdo-header-logo-container">
            <DrdoPxeLogo size={28} />
          </div>
          <h2 style={{ fontSize: "1rem", fontWeight: "700", color: "#fff", margin: 0, letterSpacing: "0.02em" }}>
            Upper Air Sounding System (UASS)
          </h2>
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            background: status.isCapturing ? (isDataRxActive ? "rgba(34, 197, 94, 0.08)" : "rgba(249, 115, 22, 0.08)") : "rgba(239, 68, 68, 0.08)",
            padding: "4px 12px",
            borderRadius: "12px",
            border: status.isCapturing ? (isDataRxActive ? "1px solid rgba(34, 197, 94, 0.2)" : "1px solid rgba(249, 115, 22, 0.2)") : "1px solid rgba(239, 68, 68, 0.2)"
          }}>
            <span className={`led-indicator ${status.isCapturing ? (isDataRxActive ? 'led-green' : 'led-orange') : 'led-red'}`} style={{ width: "6px", height: "6px" }} />
            <span style={{
              fontSize: "0.68rem",
              fontWeight: "700",
              color: status.isCapturing ? (isDataRxActive ? "var(--accent-green)" : "var(--accent-orange)") : "var(--accent-red)"
            }}>
              {status.isCapturing ? (isDataRxActive ? "CONNECTED - LIVE" : "CONNECTED - NO DATA") : "DISCONNECTED"}
            </span>
          </div>
        </div>

        {/* Right tools */}
        <div style={{ display: "flex", alignItems: "center", gap: "20px" }}>
          <div style={{ textAlign: "right", fontFamily: "var(--font-mono)", fontSize: "0.75rem", lineHeight: "1.25" }}>
            <div style={{ color: "#fff", fontWeight: "700" }}>
              {timeString ? `${timeString} UTC` : "--- UTC"}
            </div>
            <div style={{ color: "var(--text-muted)", fontSize: "0.65rem" }}>
              {dateString || "---"}
            </div>
          </div>
          <div style={{ display: "flex", gap: "14px", alignItems: "center", color: "var(--text-secondary)" }}>
            <Settings size={16} style={{ cursor: "pointer" }} onClick={() => setActiveTab("settings")} />

            {/* Quick Export Dropdown */}
            <div className="export-dropdown-container" style={{ display: "flex", alignItems: "center" }}>
              <Download
                size={16}
                style={{ cursor: "pointer", color: activeDropdown === "header" ? "var(--accent-cyan)" : "inherit" }}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveDropdown(activeDropdown === "header" ? null : "header");
                }}
              />
              {activeDropdown === "header" && (
                <div className="export-dropdown-menu" style={{ right: "-2px", marginTop: "14px" }}>
                  <div style={{ padding: "6px 12px 4px", fontSize: "0.65rem", color: "var(--text-muted)", borderBottom: "1px solid rgba(255,255,255,0.05)", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                    Quick Telemetry Export
                  </div>
                  <button className="export-dropdown-item" onClick={() => {
                    const history = dataHistoryRef.current;
                    if (history && history.length > 0) {
                      exportTelemetryAsCSV(history);
                      addConsoleLog("Quick exported telemetry data as CSV.", "success");
                    } else {
                      addConsoleLog("No telemetry log data available to export.", "error");
                    }
                    setActiveDropdown(null);
                  }}>
                    <Database size={14} style={{ color: '#3b82f6' }} /> Export as CSV
                  </button>
                  <button className="export-dropdown-item" onClick={() => {
                    const history = dataHistoryRef.current;
                    if (history && history.length > 0) {
                      const txt = generateTXTContent(history);
                      downloadTextFile(txt, "uass_telemetry_data.txt", "text/plain");
                      addConsoleLog("Quick exported telemetry data as TXT.", "success");
                    } else {
                      addConsoleLog("No telemetry log data available to export.", "error");
                    }
                    setActiveDropdown(null);
                  }}>
                    <FileText size={14} /> Export as TXT
                  </button>
                  <button className="export-dropdown-item" onClick={() => {
                    const history = dataHistoryRef.current;
                    if (history && history.length > 0) {
                      exportTelemetryAsXLSX(history);
                      addConsoleLog("Quick exported telemetry data as Excel (XLSX).", "success");
                    } else {
                      addConsoleLog("No telemetry log data available to export.", "error");
                    }
                    setActiveDropdown(null);
                  }}>
                    <Database size={14} style={{ color: '#10b981' }} /> Export as Excel (XLSX)
                  </button>
                  <button className="export-dropdown-item" onClick={() => {
                    const history = dataHistoryRef.current;
                    if (history && history.length > 0) {
                      exportTelemetryAsPDF(history);
                    } else {
                      addConsoleLog("No telemetry log data available to export.", "error");
                    }
                    setActiveDropdown(null);
                  }}>
                    <FileText size={14} style={{ color: '#ef4444' }} /> Export as PDF Report
                  </button>
                </div>
              )}
            </div>

            <HelpCircle size={16} style={{ cursor: "pointer" }} title="Help Summary" />
            <LogOut
              size={16}
              style={{ cursor: "pointer", color: "var(--accent-red)" }}
              onClick={handleLogout}
              title="Terminated Session (Logout)"
            />
          </div>
          <div style={{ width: "28px", height: "28px", borderRadius: "50%", background: "linear-gradient(135deg, var(--accent-cyan), var(--accent-blue))", border: "1px solid var(--border-color)", overflow: "hidden", display: "flex", alignItems: "center", justifyItems: "center" }}>
            <div style={{ width: "100%", height: "100%", background: "rgba(0,0,0,0.1)" }} />
          </div>
        </div>
      </header>

      {/* Middle Body Area */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Left Sidebar */}
        <aside className="sidebar" style={{ width: "220px", display: "flex", flexDirection: "column", justifyContent: "space-between", height: "100%", overflow: "hidden" }}>
          <div style={{ display: "flex", flexDirection: "column", overflow: "hidden", flex: 1 }}>
            <div style={{ paddingBottom: "16px", marginBottom: "16px", borderBottom: "1px solid rgba(255, 255, 255, 0.05)", flexShrink: 0 }}>
              <span style={{ fontSize: "0.6rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", display: "block" }}>MISSION CONTROL</span>
              <h1 style={{ fontSize: "1.1rem", fontWeight: "800", color: "var(--accent-cyan)", margin: "4px 0" }}>UASS Control</h1>
              <span style={{ fontSize: "0.65rem", color: status.isCapturing ? (isDataRxActive ? "var(--accent-green)" : "var(--accent-orange)") : "var(--text-muted)", fontWeight: "600" }}>
                {status.isCapturing ? (isDataRxActive ? "● RECEIVING LIVE DATA" : "● LINK INACTIVE (NO DATA)") : "● MISSION READY"}
              </span>
            </div>

            <nav className="no-scrollbar" style={{ display: "flex", flexDirection: "column", gap: "6px", overflowY: "auto", flex: 1, paddingRight: "4px" }}>
              <div style={{ fontSize: "0.55rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", padding: "6px 10px 2px 10px", fontWeight: "700" }}>
                Mission Control
              </div>
              {controlNavItems.map(item => (
                <button
                  key={item.id}
                  className={`sidebar-nav-btn ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id === "dashboard") {
                      setTimeout(drawChart, 100);
                    }
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}

              <div style={{ fontSize: "0.55rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", padding: "12px 10px 2px 10px", fontWeight: "700" }}>
                Visualization
              </div>
              {visualNavItems.map(item => (
                <button
                  key={item.id}
                  className={`sidebar-nav-btn ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id === "realtime_analysis") {
                      setTimeout(drawAnalysisChart, 100);
                    }
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}

              <div style={{ fontSize: "0.55rem", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", padding: "12px 10px 2px 10px", fontWeight: "700" }}>
                System
              </div>
              {systemNavItems.map(item => (
                <button
                  key={item.id}
                  className={`sidebar-nav-btn ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTab(item.id);
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          </div>

          {/* Signal Strength */}
          <div className="signal-strength-container" style={{ flexShrink: 0, marginTop: "10px" }}>
            <div className="signal-strength-title">SIGNAL STRENGTH</div>
            <div className="signal-bars">
              <div className={`signal-bar ${status.isCapturing && isDataRxActive ? 'active' : ''}`} style={{ height: "4px" }} />
              <div className={`signal-bar ${status.isCapturing && isDataRxActive ? 'active' : ''}`} style={{ height: "7px" }} />
              <div className={`signal-bar ${status.isCapturing && isDataRxActive ? 'active' : ''}`} style={{ height: "10px" }} />
              <div className={`signal-bar ${status.isCapturing && isDataRxActive ? 'active' : ''}`} style={{ height: "13px" }} />
              <div className={`signal-bar`} style={{ height: "16px" }} />
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <div className="main-content-wrapper" style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* Quick Header Banner for Ingestion controls */}
          <div style={{
            height: "44px",
            background: "rgba(18, 24, 38, 0.4)",
            borderBottom: "1px solid var(--border-color)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 20px",
            flexShrink: 0
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.75rem", color: "var(--text-secondary)" }}>
              <span>LINK SOURCE: <strong style={{ color: "var(--accent-cyan)" }}>{config.connection.type.toUpperCase()}</strong></span>
              <span style={{ color: "rgba(255,255,255,0.1)" }}>|</span>
              <span>PORT: <strong style={{ color: "#fff" }}>{config.connection.serialPort}</strong></span>
              <span style={{ color: "rgba(255,255,255,0.1)" }}>|</span>
              <span>BAUD: <strong style={{ color: "#fff" }}>{config.connection.serialBaud}</strong></span>
            </div>

            <div style={{ display: "flex", gap: "10px" }}>
              {status.isCapturing ? (
                <button className="btn btn-danger" onClick={handleStopCapture} style={{ padding: "4px 12px", fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "4px" }}>
                  <Square size={12} /> STOP STREAM
                </button>
              ) : (
                <button className="btn btn-success" onClick={handleStartCapture} style={{ padding: "4px 12px", fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "4px" }}>
                  <Play size={12} fill="black" /> START STREAM
                </button>
              )}
            </div>
          </div>

          <div className="panel-content" style={{ flex: 1, overflowY: "auto", padding: "16px" }}>

            {/* 1. DASHBOARD TAB */}
            {activeTab === "dashboard" && (
              <div className="mission-dashboard-grid animate-fade-in">
                {/* ROW 1: LIVE SENSOR DATA (col-8) & CONNECTION STATUS (col-4) */}
                <div className="col-8 glass-card-aerospace" style={{ display: "flex", flexDirection: "column" }}>
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><Activity size={14} /> LIVE SENSOR DATA</span>
                    <span style={{ fontSize: "0.65rem", color: "var(--accent-green)", fontWeight: "700" }}>● REAL-TIME BROADCAST</span>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: "12px", flex: 1 }}>
                    {(() => {
                      const activeParams = config.parameters.filter(p => p.mode !== "ignore");
                      return activeParams.map((p) => {
                        const val = latestPacket && latestPacket.isValid ? latestPacket.values[p.name] : null;
                        const color = getParamColor(p.name);
                        const isFlashed = flashingCards[p.name];
                        const trend = val !== null ? getParamTrend(p.name, val) : { text: "stable", color: "var(--text-muted)", symbol: "■" };

                        let displayVal = "---";
                        if (val !== null) {
                          if (p.name.toLowerCase().includes("time")) {
                            displayVal = `${Math.floor(val / 3600).toString().padStart(2, '0')}:${Math.floor((val % 3600) / 60).toString().padStart(2, '0')}:${Math.floor(val % 60).toString().padStart(2, '0')}`;
                          } else {
                            displayVal = p.dataType.startsWith("float") ? val.toFixed(2) : val.toFixed(0);
                          }
                        }

                        const label = p.name.replace(/_/g, " ").toUpperCase();
                        const icon = getParamIcon(p.name);

                        return (
                          <div
                            key={p.name}
                            className={`telemetry-sensor-card ${isFlashed ? 'flash' : ''}`}
                            style={{
                              height: "90px",
                              padding: "10px 12px",
                              background: "rgba(18, 24, 38, 0.45)",
                              borderLeft: `2px solid ${color.hex}`,
                              opacity: (status.isCapturing && !isDataRxActive) ? 0.5 : 1,
                              transition: "opacity 0.3s ease"
                            }}
                          >
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <span style={{ fontSize: "0.65rem", color: "var(--text-secondary)", fontWeight: "600" }}>{label}</span>
                              <span style={{ color: color.hex }}>{icon}</span>
                            </div>
                            <div style={{ display: "flex", alignItems: "baseline", gap: "4px", margin: "4px 0" }}>
                              <span style={{ fontSize: "1.25rem", fontWeight: "800", color: "#fff", fontFamily: "var(--font-mono)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {displayVal}
                              </span>
                              <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>{p.unit}</span>
                            </div>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.6rem", color: "var(--text-muted)" }}>
                              <span style={{ color: (status.isCapturing && !isDataRxActive) ? "var(--accent-orange)" : trend.color }}>
                                {(status.isCapturing && !isDataRxActive) ? "[STALE]" : trend.text}
                              </span>
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>

                <div className="col-4 glass-card-aerospace">
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><Radio size={14} /> CONNECTION STATUS</span>
                  </div>
                  <table style={{ width: "100%", fontSize: "0.75rem", borderCollapse: "collapse" }}>
                    <tbody>
                      <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.03)" }}>
                        <td style={{ padding: "8px 0", color: "var(--text-secondary)" }}>Serial Port</td>
                        <td style={{ padding: "8px 0", textAlign: "right", fontWeight: "700", color: "#fff", fontFamily: "var(--font-mono)" }}>
                          {config.connection.serialPort}
                        </td>
                      </tr>
                      <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.03)" }}>
                        <td style={{ padding: "8px 0", color: "var(--text-secondary)" }}>Baud Rate</td>
                        <td style={{ padding: "8px 0", textAlign: "right", fontWeight: "700", color: "#fff", fontFamily: "var(--font-mono)" }}>
                          {config.connection.serialBaud}
                        </td>
                      </tr>
                      <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.03)" }}>
                        <td style={{ padding: "8px 0", color: "var(--text-secondary)" }}>Packets Received</td>
                        <td style={{ padding: "8px 0", textAlign: "right", fontWeight: "700", color: "var(--accent-green)", fontFamily: "var(--font-mono)" }}>
                          {status.packetCount.toLocaleString()}
                        </td>
                      </tr>
                      <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.03)" }}>
                        <td style={{ padding: "8px 0", color: "var(--text-secondary)" }}>Packets Lost</td>
                        <td style={{ padding: "8px 0", textAlign: "right", fontWeight: "700", color: "var(--accent-red)", fontFamily: "var(--font-mono)" }}>
                          0
                        </td>
                      </tr>
                      <tr>
                        <td style={{ padding: "8px 0", color: "var(--text-secondary)" }}>Last Pulse</td>
                        <td style={{ padding: "8px 0", textAlign: "right", fontWeight: "700", color: "var(--accent-cyan)", fontFamily: "var(--font-mono)" }}>
                          {status.isCapturing ? "24ms ago" : "---"}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* ROW 2: REAL-TIME SENSOR TRENDS (col-12) */}
                <div className="col-12 glass-card-aerospace">
                  <div className="aerospace-card-header" style={{ marginBottom: "8px" }}>
                    <div>
                      <span className="aerospace-card-title"><Activity size={14} /> REAL-TIME SENSOR TRENDS</span>
                      <div style={{ fontSize: "0.65rem", color: "var(--text-muted)", marginTop: "2px" }}>Multichannel spectral data flow</div>
                    </div>
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <button
                        className="btn btn-primary"
                        onClick={() => {
                          chartIsPausedRef.current = !chartIsPausedRef.current;
                          setChartIsPaused(chartIsPausedRef.current);
                        }}
                        style={{ padding: "6px 14px", fontSize: "0.75rem", background: "var(--accent-cyan)", color: "#000", fontWeight: "700", borderRadius: "4px", border: "none", cursor: "pointer" }}
                      >
                        {chartIsPaused ? "RESUME" : "PAUSE"}
                      </button>
                    </div>
                  </div>

                  <div className="chart-wrapper" style={{ height: "200px" }}>
                    <canvas ref={canvasRef} className="chart-canvas" />
                  </div>

                  {/* Chart Legend */}
                  <div style={{ display: "flex", gap: "16px", marginTop: "8px", fontSize: "0.68rem", fontFamily: "var(--font-mono)" }}>
                    {config.parameters.filter(p => (p.mode === "both" || p.mode === "plot") && selectedPlotParams[p.name]).slice(0, 4).map((p) => {
                      const color = getParamColor(p.name);
                      return (
                        <div key={p.name} style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                          <div style={{ width: "10px", height: "6px", backgroundColor: color.hex }} />
                          <span style={{ color: "var(--text-secondary)" }}>{p.name.replace(/_/g, ' ').toUpperCase()}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* ROW 3: FRAME CONFIGURATION (col-8) & PACKET MONITOR (col-4) */}
                <div className="col-8 glass-card-aerospace">
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><Sliders size={14} /> FRAME CONFIGURATION</span>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button className="btn" style={{ padding: "4px 10px", fontSize: "0.65rem", borderColor: "rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.02)", cursor: "pointer" }} onClick={handleAddParam}>ADD</button>
                      <button className="btn" style={{ padding: "4px 10px", fontSize: "0.65rem", borderColor: "rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.02)", cursor: "pointer" }} onClick={() => handleSaveConfig(config)}>SAVE</button>
                    </div>
                  </div>

                  <div style={{ maxHeight: "200px", overflowY: "auto" }}>
                    <table className="aerospace-table" style={{ fontSize: "0.72rem" }}>
                      <thead>
                        <tr>
                          <th style={{ padding: "6px 8px" }}>EN</th>
                          <th style={{ padding: "6px 8px" }}>PARAM NAME</th>
                          <th style={{ padding: "6px 8px" }}>TYPE</th>
                          <th style={{ padding: "6px 8px" }}>SIZE</th>
                          <th style={{ padding: "6px 8px" }}>OFFSET</th>
                          <th style={{ padding: "6px 8px" }}>PLOT</th>
                          <th style={{ padding: "6px 8px" }}>ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {config.parameters.map((p, idx) => {
                          const offsetInfo = frameBytesInfo.offsets[p.name] || { start: 0 };
                          return (
                            <tr key={p.name}>
                              <td style={{ padding: "6px 8px" }}>
                                <input
                                  type="checkbox"
                                  checked={p.mode !== "ignore"}
                                  onChange={(e) => {
                                    const newMode = e.target.checked ? "both" : "ignore";
                                    handleUpdateParam(idx, "mode", newMode);
                                  }}
                                  style={{ accentColor: "var(--accent-cyan)", cursor: "pointer" }}
                                />
                              </td>
                              <td style={{ padding: "6px 8px", fontWeight: "700", color: "#fff" }}>{p.name.toUpperCase()}</td>
                              <td style={{ padding: "6px 8px" }}>{p.dataType.toUpperCase()}</td>
                              <td style={{ padding: "6px 8px" }}>{getDataTypeSize(p.dataType)}</td>
                              <td style={{ padding: "6px 8px" }}>{offsetInfo.start}</td>
                              <td style={{ padding: "6px 8px", color: p.mode === "both" || p.mode === "plot" ? "var(--accent-green)" : "var(--text-muted)", fontWeight: "700" }}>
                                {p.mode === "both" || p.mode === "plot" ? "ON" : "OFF"}
                              </td>
                              <td style={{ padding: "6px 8px" }}>
                                <div style={{ display: "flex", gap: "10px" }}>
                                  <button onClick={() => { setActiveTab("frame_editor"); }} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer", padding: 0 }}><Sliders size={12} /></button>
                                  <button onClick={() => handleRemoveParam(idx)} style={{ background: "none", border: "none", color: "var(--accent-red)", cursor: "pointer", padding: 0 }}><Trash2 size={12} /></button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="col-4 glass-card-aerospace">
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><Terminal size={14} /> PACKET MONITOR</span>
                  </div>
                  <div style={{ maxHeight: "200px", overflowY: "auto" }}>
                    <table className="aerospace-table" style={{ fontSize: "0.7rem" }}>
                      <thead>
                        <tr>
                          <th style={{ padding: "6px 8px" }}>NO</th>
                          <th style={{ padding: "6px 8px" }}>TIMESTAMP</th>
                          <th style={{ padding: "6px 8px" }}>SIZE</th>
                          <th style={{ padding: "6px 8px" }}>STATUS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {consoleLogs.filter(log => !log.text).slice(0, 8).map((log, index) => {
                          const isErr = !log.isValid;
                          return (
                            <tr key={index} className={isErr ? "error-row" : ""}>
                              <td style={{ padding: "6px 8px" }}>#{status.packetCount - index}</td>
                              <td style={{ padding: "6px 8px" }}>{new Date(log.timestamp).toLocaleTimeString() + "." + (log.timestamp % 1000).toString().padStart(3, '0')}</td>
                              <td style={{ padding: "6px 8px" }}>{frameBytesInfo.total}B</td>
                              <td style={{ padding: "6px 8px", color: isErr ? "var(--accent-red)" : "var(--accent-green)", fontWeight: "700" }}>
                                {log.isValid ? "VALID" : "CRC_ERR"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* 2. FRAME EDITOR VIEW */}
            {activeTab === "frame_editor" && localConfig && (
              <div className="config-grid-layout animate-fade-in">
                <aside className="glass-card config-card" style={{ height: "fit-content" }}>
                  <h2 className="panel-title"><Settings size={16} /> Frame Properties</h2>

                  <div className="form-group">
                    <label>Sync Word Header (Hex representation)</label>
                    <input
                      type="text"
                      className="input-field"
                      value={localConfig.syncHeader}
                      onChange={(e) => updateLocalField("syncHeader", e.target.value)}
                      placeholder="e.g. AA55"
                    />
                  </div>

                  <div className="form-group">
                    <label>Byte Endianness</label>
                    <select
                      className="select-field"
                      value={localConfig.byteOrder}
                      onChange={(e) => updateLocalField("byteOrder", e.target.value)}
                    >
                      <option value="little">Little Endian (standard Intel/ARM)</option>
                      <option value="big">Big Endian (standard Network/Motorola)</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label>Verification Checksum</label>
                    <select
                      className="select-field"
                      value={localConfig.checksumType}
                      onChange={(e) => updateLocalField("checksumType", e.target.value)}
                    >
                      <option value="none">None (No validation)</option>
                      <option value="checksum8">8-Bit Checksum (Modulo 256 Sum)</option>
                      <option value="crc16">CRC-16 (CCITT Polynomial)</option>
                      <option value="crc32">CRC-32 (IEEE Polynomial)</option>
                    </select>
                  </div>

                  <div style={{ marginTop: "24px", paddingTop: "16px", borderTop: "1px solid var(--border-color)" }}>
                    <h3 style={{ fontSize: "0.9rem", fontWeight: "600", marginBottom: "12px" }}>Byte Allocation Summary</h3>
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.85rem", fontFamily: "var(--font-mono)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: "var(--text-muted)" }}>Sync Word:</span>
                        <span style={{ color: "#fff" }}>{frameBytesInfo.sync} Bytes</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: "var(--text-muted)" }}>Parameters Payload:</span>
                        <span style={{ color: "#fff" }}>{frameBytesInfo.params} Bytes</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: "var(--text-muted)" }}>Verification Field:</span>
                        <span style={{ color: "#fff" }}>{frameBytesInfo.checksum} Bytes</span>
                      </div>
                      <div style={{
                        display: "flex",
                        justifyContent: "space-between",
                        borderTop: "1px solid var(--border-color)",
                        paddingTop: "8px",
                        fontWeight: "600",
                        color: "var(--accent-cyan)"
                      }}>
                        <span>TOTAL SIZE:</span>
                        <span>{frameBytesInfo.total} Bytes</span>
                      </div>
                    </div>

                    {/* Visual Frame Byte allocation map */}
                    <div style={{ marginTop: "16px" }}>
                      <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)", fontWeight: "600" }}>VISUAL FRAME BYTE ADDRESS MAP:</span>
                      {renderFrameByteMap()}
                    </div>
                  </div>

                  <div style={{ marginTop: "32px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    <button
                      className="btn btn-primary"
                      onClick={() => handleSaveConfig(localConfig)}
                      style={{ width: "100%" }}
                    >
                      Apply & Save Frame Config
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => setLocalConfig(config)}
                      style={{ width: "100%" }}
                    >
                      Reset to Active Settings
                    </button>
                  </div>
                </aside>

                <main className="glass-card config-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
                    <h2 className="panel-title" style={{ borderBottom: "none", marginBottom: 0, paddingBottom: 0 }}>
                      <Sliders size={16} /> Configure Incoming Data Frame Layout
                    </h2>
                    <button className="btn btn-secondary" onClick={handleAddParam}>
                      <Plus size={16} /> Add Field
                    </button>
                  </div>

                  <div className="config-table-container">
                    <table className="config-table">
                      <thead>
                        <tr>
                          <th>Byte Order</th>
                          <th>Parameter Name</th>
                          <th>Data Type</th>
                          <th>Size (B)</th>
                          <th>Unit</th>
                          <th>Scale</th>
                          <th>Offset</th>
                          <th>Mode Config</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {localConfig.parameters.map((p, idx) => {
                          const offsetInfo = frameBytesInfo.offsets[p.name] || { start: 0 };

                          return (
                            <tr key={idx}>
                              <td style={{ fontFamily: "var(--font-mono)", color: "var(--accent-cyan)", width: "90px" }}>
                                B{offsetInfo.start} - B{offsetInfo.start + getDataTypeSize(p.dataType) - 1}
                              </td>
                              <td>
                                <input
                                  type="text"
                                  className="input-field"
                                  value={p.name}
                                  onChange={(e) => handleUpdateParam(idx, "name", e.target.value)}
                                  style={{ padding: "4px 8px", fontSize: "0.8rem", width: "150px" }}
                                />
                              </td>
                              <td>
                                <select
                                  className="select-field"
                                  value={p.dataType}
                                  onChange={(e) => handleUpdateParam(idx, "dataType", e.target.value)}
                                  style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                                >
                                  <option value="uint8">uint8</option>
                                  <option value="int8">int8</option>
                                  <option value="uint16">uint16</option>
                                  <option value="int16">int16</option>
                                  <option value="uint32">uint32</option>
                                  <option value="int32">int32</option>
                                  <option value="float32">float32</option>
                                  <option value="float64">float64</option>
                                </select>
                              </td>
                              <td style={{ textAlign: "center", fontWeight: "600" }}>
                                {getDataTypeSize(p.dataType)}
                              </td>
                              <td>
                                <input
                                  type="text"
                                  className="input-field"
                                  value={p.unit}
                                  onChange={(e) => handleUpdateParam(idx, "unit", e.target.value)}
                                  style={{ padding: "4px 8px", fontSize: "0.8rem", width: "60px" }}
                                  placeholder="e.g. °C"
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  className="input-field"
                                  value={p.scale}
                                  onChange={(e) => handleUpdateParam(idx, "scale", e.target.value)}
                                  style={{ padding: "4px 8px", fontSize: "0.8rem", width: "80px" }}
                                  step="0.0001"
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  className="input-field"
                                  value={p.offset}
                                  onChange={(e) => handleUpdateParam(idx, "offset", e.target.value)}
                                  style={{ padding: "4px 8px", fontSize: "0.8rem", width: "80px" }}
                                />
                              </td>
                              <td>
                                <select
                                  className="select-field"
                                  value={p.mode}
                                  onChange={(e) => handleUpdateParam(idx, "mode", e.target.value)}
                                  style={{ padding: "4px 8px", fontSize: "0.8rem" }}
                                >
                                  <option value="both">Both Show & Plot</option>
                                  <option value="display">Digital Display Only</option>
                                  <option value="plot">Graphical Plot Only</option>
                                  <option value="ignore">Ignore Parameter</option>
                                </select>
                              </td>
                              <td>
                                <div className="reorder-btns">
                                  <button
                                    className="icon-btn"
                                    onClick={() => handleMoveParam(idx, -1)}
                                    disabled={idx === 0}
                                    title="Move up"
                                  >
                                    <ChevronUp size={14} />
                                  </button>
                                  <button
                                    className="icon-btn"
                                    onClick={() => handleMoveParam(idx, 1)}
                                    disabled={idx === localConfig.parameters.length - 1}
                                    title="Move down"
                                  >
                                    <ChevronDown size={14} />
                                  </button>
                                  <button
                                    className="icon-btn delete"
                                    onClick={() => handleRemoveParam(idx)}
                                    title="Delete parameter"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginTop: "16px", display: "flex", gap: "8px", fontSize: "0.8rem", color: "var(--text-secondary)", alignItems: "center" }}>
                    <Info size={14} style={{ color: "var(--accent-cyan)" }} />
                    <span>Telemetry packing order follows the exact top-to-bottom sequence defined here. Modify fields to match your microcontroller firmware transmission format.</span>
                  </div>
                </main>
              </div>
            )}

            {/* 3. LIVE TELEMETRY TAB */}
            {activeTab === "live_telemetry" && (
              <div className="col-12 glass-card-aerospace animate-fade-in" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                <div className="aerospace-card-header" style={{ marginBottom: "0" }}>
                  <div>
                    <span className="aerospace-card-title"><Activity size={16} /> Live Telemetry Channels</span>
                    <div style={{ fontSize: "0.7rem", color: "var(--text-muted)", marginTop: "2px" }}>All active and mapped sensor data</div>
                  </div>

                  {/* Search filter input */}
                  <div style={{ position: "relative", width: "200px" }}>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Search parameter..."
                      value={telemetrySearchQuery}
                      onChange={(e) => setTelemetrySearchQuery(e.target.value)}
                      style={{ fontSize: "0.75rem", padding: "6px 12px", background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: "4px" }}
                    />
                  </div>
                </div>

                {/* Parameter Visibility Toggles */}
                <div style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "8px",
                  padding: "12px",
                  background: "rgba(18, 24, 38, 0.4)",
                  borderRadius: "8px",
                  border: "1px solid var(--border-color)",
                  alignItems: "center"
                }}>
                  <span style={{ fontSize: "0.7rem", color: "var(--text-secondary)", fontWeight: "700", marginRight: "8px" }}>FILTER CHANNELS:</span>
                  {config.parameters.map(p => {
                    const isChecked = visibleTelemetryParams[p.name] !== false;
                    const color = getParamColor(p.name);
                    return (
                      <button
                        key={p.name}
                        onClick={() => setVisibleTelemetryParams(prev => ({ ...prev, [p.name]: !isChecked }))}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                          padding: "4px 10px",
                          borderRadius: "4px",
                          border: `1px solid ${isChecked ? color.hex : "rgba(255,255,255,0.05)"}`,
                          background: isChecked ? `rgba(${color.rgb}, 0.08)` : "transparent",
                          color: isChecked ? "#fff" : "var(--text-muted)",
                          fontSize: "0.68rem",
                          fontWeight: "600",
                          cursor: "pointer",
                          transition: "all 0.2s"
                        }}
                      >
                        <span style={{ width: "6px", height: "6px", borderRadius: "50%", background: color.hex }} />
                        {p.name.replace(/_/g, " ")}
                      </button>
                    );
                  })}
                  <div style={{ marginLeft: "auto", display: "flex", gap: "8px" }}>
                    <button onClick={handleSelectAllTelemetry} style={{ background: "none", border: "none", color: "var(--accent-cyan)", fontSize: "0.68rem", cursor: "pointer" }}>Select All</button>
                    <span style={{ color: "rgba(255,255,255,0.1)" }}>|</span>
                    <button onClick={handleClearAllTelemetry} style={{ background: "none", border: "none", color: "var(--text-muted)", fontSize: "0.68rem", cursor: "pointer" }}>Clear All</button>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "16px" }}>
                  {config.parameters
                    .filter(p => visibleTelemetryParams[p.name] !== false)
                    .filter(p => p.name.toLowerCase().includes(telemetrySearchQuery.toLowerCase()))
                    .map((p) => {
                      const val = latestPacket && latestPacket.isValid ? latestPacket.values[p.name] : null;
                      const isFlashed = flashingCards[p.name];
                      const color = getParamColor(p.name);
                      const trend = val !== null ? getParamTrend(p.name, val) : { text: "stable", color: "var(--text-muted)", symbol: "■" };
                      const stats = paramStats[p.name];

                      return (
                        <div
                          key={p.name}
                          className="glass-card"
                          style={{
                            padding: "16px",
                            borderTop: `3px solid ${color.hex}`,
                            background: isFlashed ? "rgba(255, 255, 255, 0.02)" : "rgba(18, 24, 38, 0.65)",
                            transition: "background 0.3s ease"
                          }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                              <span style={{ color: color.hex }}>{getParamIcon(p.name)}</span>
                              <span style={{ fontSize: "0.85rem", fontWeight: "700", textTransform: "uppercase" }}>{p.name.replace(/_/g, " ")}</span>
                            </div>
                            <span style={{ fontSize: "0.65rem", background: "rgba(255, 255, 255, 0.05)", padding: "2px 6px", borderRadius: "4px", color: "var(--text-muted)" }}>
                              {p.dataType}
                            </span>
                          </div>

                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "12px 0" }}>
                            <span style={{ fontSize: "2.2rem", fontWeight: "800", fontFamily: "var(--font-mono)" }}>
                              {val !== null ? (p.dataType.startsWith("float") ? val.toFixed(3) : Math.round(val)) : "---"}
                            </span>

                            {/* Inline Sparkline mini trend chart */}
                            <div style={{ width: "100px", height: "30px" }}>
                              <Sparkline data={dataHistoryRef.current} paramName={p.name} color={color.hex} />
                            </div>
                          </div>

                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px dashed rgba(255, 255, 255, 0.05)", paddingTop: "10px", fontSize: "0.75rem", fontFamily: "var(--font-mono)" }}>
                            <span style={{ color: trend.color }}>{trend.text}</span>
                            <div style={{ display: "flex", gap: "10px", color: "var(--text-muted)", fontSize: "0.68rem" }}>
                              <span>MIN: {stats ? stats.min.toFixed(1) : "---"}</span>
                              <span>MAX: {stats ? stats.max.toFixed(1) : "---"}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* 4. GRAPHS VIEW */}
            {activeTab === "graph_analytics" && (() => {
              const activeParams = config.parameters.filter(p =>
                (p.mode === "both" || p.mode === "plot") && selectedPlotParams[p.name]
              );

              // Calculate stats summary dynamically
              const statsSummary = activeParams.map(p => {
                const vals = dataHistoryRef.current.map(pkt => pkt.values[p.name]).filter(v => v !== undefined && v !== null);
                if (vals.length === 0) {
                  return { name: p.name, unit: p.unit, min: "---", max: "---", avg: "---", std: "---", count: 0 };
                }
                const min = Math.min(...vals);
                const max = Math.max(...vals);
                const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
                const variance = vals.reduce((a, b) => a + Math.pow(b - avg, 2), 0) / vals.length;
                const std = Math.sqrt(variance);
                return {
                  name: p.name,
                  unit: p.unit,
                  min: min.toFixed(2),
                  max: max.toFixed(2),
                  avg: avg.toFixed(2),
                  std: std.toFixed(2),
                  count: vals.length
                };
              });

              return (
                <div className="col-12 glass-card-aerospace animate-fade-in" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><BarChart2 size={16} /> Real-Time Telemetry Graph Analyzer</span>
                    <div style={{ display: "flex", gap: "10px" }}>
                      <button
                        className="btn"
                        onClick={() => {
                          const all = {};
                          config.parameters.forEach(p => {
                            if (p.mode === "both" || p.mode === "plot") all[p.name] = true;
                          });
                          setSelectedPlotParams(all);
                        }}
                        style={{ padding: "4px 8px", fontSize: "0.68rem", cursor: "pointer" }}
                      >
                        Select All
                      </button>
                      <button
                        className="btn btn-secondary"
                        onClick={() => setSelectedPlotParams({})}
                        style={{ padding: "4px 8px", fontSize: "0.68rem", cursor: "pointer" }}
                      >
                        Clear All
                      </button>
                      <button
                        className="btn btn-secondary"
                        onClick={() => {
                          chartIsPausedRef.current = !chartIsPausedRef.current;
                          setChartIsPaused(chartIsPausedRef.current);
                        }}
                        style={{ padding: "4px 10px", fontSize: "0.7rem", background: "var(--accent-cyan)", color: "#000", fontWeight: "700", border: "none", cursor: "pointer" }}
                      >
                        {chartIsPaused ? "Resume Graph" : "Pause Graph"}
                      </button>
                    </div>
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "16px" }}>
                    <div className="chart-wrapper" style={{ height: "350px" }}>
                      <canvas ref={canvasRef} className="chart-canvas" />
                    </div>

                    <div style={{ marginTop: "6px" }}>
                      <span style={{ fontSize: "0.68rem", color: "var(--text-muted)", display: "block", marginBottom: "6px", textTransform: "uppercase", fontWeight: "700" }}>
                        Toggle Plot Parameters
                      </span>
                      <div className="plot-selector-grid" style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                        {config.parameters.filter(p => p.mode === "both" || p.mode === "plot").map((p) => {
                          const isChecked = selectedPlotParams[p.name] || false;
                          const color = getParamColor(p.name);

                          return (
                            <button
                              key={p.name}
                              className={`plot-checkbox-btn ${isChecked ? 'checked' : ''}`}
                              onClick={() => {
                                setSelectedPlotParams(prev => ({
                                  ...prev,
                                  [p.name]: !prev[p.name]
                                }));
                              }}
                              style={{
                                "--accent-color": color.hex,
                                "--accent-rgb": color.rgb,
                                padding: "6px 12px",
                                fontSize: "0.72rem",
                                fontWeight: "600",
                                cursor: "pointer",
                                border: `1px solid ${isChecked ? color.hex : "rgba(255,255,255,0.05)"}`,
                                background: isChecked ? `rgba(${color.rgb}, 0.08)` : "transparent",
                                color: isChecked ? "#fff" : "var(--text-muted)",
                                borderRadius: "4px",
                                transition: "all 0.2s"
                              }}
                            >
                              <span style={{
                                width: "6px",
                                height: "6px",
                                borderRadius: "50%",
                                backgroundColor: isChecked ? color.hex : "transparent",
                                border: `1px solid ${color.hex}`,
                                display: "inline-block",
                                marginRight: "6px"
                              }}></span>
                              {p.name.replace(/_/g, " ")}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Running Statistical Analysis panel */}
                    <div className="glass-card" style={{ padding: "16px", background: "rgba(18, 24, 38, 0.4)", border: "1px solid var(--border-color)", borderRadius: "8px", marginTop: "10px" }}>
                      <h4 style={{ fontSize: "0.8rem", fontWeight: "700", marginBottom: "12px", color: "var(--accent-cyan)", textTransform: "uppercase" }}>Selected Parameters Real-Time Statistical Summary</h4>
                      <div style={{ overflowX: "auto" }}>
                        <table className="aerospace-table" style={{ fontSize: "0.72rem" }}>
                          <thead>
                            <tr>
                              <th style={{ padding: "6px 8px" }}>Parameter</th>
                              <th style={{ padding: "6px 8px" }}>Unit</th>
                              <th style={{ padding: "6px 8px" }}>Minimum</th>
                              <th style={{ padding: "6px 8px" }}>Maximum</th>
                              <th style={{ padding: "6px 8px" }}>Average</th>
                              <th style={{ padding: "6px 8px" }}>Std Dev</th>
                              <th style={{ padding: "6px 8px" }}>Samples Count</th>
                            </tr>
                          </thead>
                          <tbody>
                            {statsSummary.length > 0 ? (
                              statsSummary.map(stat => (
                                <tr key={stat.name}>
                                  <td style={{ padding: "6px 8px", fontWeight: "700", color: "#fff" }}>{stat.name.replace(/_/g, " ").toUpperCase()}</td>
                                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", color: "var(--text-muted)" }}>{stat.unit}</td>
                                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", color: "var(--accent-cyan)" }}>{stat.min}</td>
                                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", color: "var(--accent-orange)" }}>{stat.max}</td>
                                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", color: "var(--accent-green)" }}>{stat.avg}</td>
                                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)" }}>{stat.std}</td>
                                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", color: "var(--text-muted)" }}>{stat.count}</td>
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <td colSpan={7} style={{ padding: "12px", textAlign: "center", color: "var(--text-muted)" }}>
                                  Select parameters above to calculate real-time statistics
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* PACKET INSPECTOR TAB */}
            {activeTab === "packet_inspector" && (() => {
              const history = dataHistoryRef.current;
              const inspectPacket = history.length > 0
                ? (history[history.length - 1 - selectedInspectPacketIdx] || history[history.length - 1])
                : latestPacket;

              const hoveredParamInfo = hoveredParam && config.parameters.find(p => p.name === hoveredParam) ? (() => {
                const p = config.parameters.find(param => param.name === hoveredParam);
                const val = inspectPacket && inspectPacket.isValid ? inspectPacket.values[p.name] : null;
                const offset = frameBytesInfo.offsets[p.name] || { start: 0, size: 0 };
                return {
                  name: p.name,
                  dataType: p.dataType,
                  unit: p.unit,
                  scale: p.scale,
                  offset: p.offset,
                  startByte: offset.start,
                  size: offset.size,
                  value: val
                };
              })() : null;

              return (
                <div className="mission-dashboard-grid animate-fade-in" style={{ gridTemplateColumns: "1.2fr 1.8fr", gap: "16px" }}>
                  <div className="glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
                    <div className="aerospace-card-header">
                      <span className="aerospace-card-title"><Terminal size={14} /> LIVE HEXADECIMAL FRAME MONITOR</span>

                      {/* Packet Selection List */}
                      {history.length > 0 && (
                        <select
                          className="select-field"
                          value={selectedInspectPacketIdx}
                          onChange={(e) => setSelectedInspectPacketIdx(parseInt(e.target.value))}
                          style={{ fontSize: "0.7rem", padding: "4px 8px", width: "160px", background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", cursor: "pointer" }}
                        >
                          {history.slice(-15).reverse().map((pkt, idx) => {
                            const actualIdx = history.length - 1 - idx;
                            return (
                              <option key={actualIdx} value={idx}>
                                Packet #{actualIdx + 1} ({new Date(pkt.timestamp).toLocaleTimeString()})
                              </option>
                            );
                          })}
                        </select>
                      )}
                    </div>

                    <div style={{ background: "rgba(7, 10, 19, 0.95)", border: "1px solid var(--border-color)", borderRadius: "8px", padding: "18px", minHeight: "180px", marginBottom: "8px" }}>
                      <div className="hex-grid" style={{ display: "flex", flexWrap: "wrap", gap: "8px", fontFamily: "var(--font-mono)", fontSize: "0.95rem" }}>
                        {inspectPacket && inspectPacket.rawBytes ? renderHexBytes(inspectPacket.rawBytes) : (
                          <div style={{ color: "var(--text-muted)", fontStyle: "italic", fontSize: "0.85rem" }}>
                            Awaiting live packet stream... (Or inject hex below)
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: "flex", flexWrap: "wrap", gap: "12px", fontSize: "0.68rem", fontFamily: "var(--font-mono)", padding: "10px", background: "rgba(255,255,255,0.02)", borderRadius: "4px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}><span style={{ width: "8px", height: "8px", background: "var(--accent-cyan)", borderRadius: "2px" }} /><span>Sync Header</span></div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}><span style={{ width: "8px", height: "8px", background: "var(--accent-blue)", borderRadius: "2px" }} /><span>Payload Field</span></div>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}><span style={{ width: "8px", height: "8px", background: "var(--accent-orange)", borderRadius: "2px" }} /><span>Checksum</span></div>
                    </div>

                    {/* Simulation hex injector */}
                    <div style={{ borderTop: "1px solid var(--border-color)", paddingTop: "12px", marginTop: "8px" }}>
                      <div style={{ fontSize: "0.75rem", fontWeight: "700", marginBottom: "8px" }}>SIMULATE CUSTOM TELEMETRY FRAME</div>
                      <div style={{ display: "flex", gap: "10px" }}>
                        <input
                          type="text"
                          className="input-field"
                          value={manualHex}
                          onChange={(e) => setManualHex(e.target.value)}
                          placeholder="Hex sequence..."
                          style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", padding: "6px 12px", flex: 1 }}
                        />
                        <button className="btn btn-primary" onClick={handleInjectHex} style={{ padding: "6px 12px", fontSize: "0.75rem", cursor: "pointer" }}>
                          Inject Frame
                        </button>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                    {/* Hover Parameters Decoder Sidebar */}
                    <div className="glass-card-aerospace" style={{ padding: "16px" }}>
                      <div className="aerospace-card-header">
                        <span className="aerospace-card-title"><Sliders size={14} /> BINARY DECODER DETAILS</span>
                      </div>

                      {hoveredParamInfo ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.75rem" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.03)", paddingBottom: "6px" }}>
                            <span style={{ color: "var(--text-secondary)" }}>Selected Parameter:</span>
                            <span style={{ fontWeight: "700", color: "#fff", textTransform: "uppercase" }}>{hoveredParamInfo.name.replace(/_/g, " ")}</span>
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.03)", paddingBottom: "6px" }}>
                            <span style={{ color: "var(--text-secondary)" }}>Byte Address Range:</span>
                            <span style={{ fontFamily: "var(--font-mono)", color: "var(--accent-cyan)" }}>
                              Bytes {hoveredParamInfo.startByte} to {hoveredParamInfo.startByte + hoveredParamInfo.size - 1} ({hoveredParamInfo.size} bytes)
                            </span>
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.03)", paddingBottom: "6px" }}>
                            <span style={{ color: "var(--text-secondary)" }}>Data Type:</span>
                            <span style={{ fontFamily: "var(--font-mono)" }}>{hoveredParamInfo.dataType}</span>
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.03)", paddingBottom: "6px" }}>
                            <span style={{ color: "var(--text-secondary)" }}>Parsing Scale / Offset:</span>
                            <span>×{hoveredParamInfo.scale} + {hoveredParamInfo.offset}</span>
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", paddingTop: "6px", fontSize: "0.85rem" }}>
                            <span style={{ color: "var(--text-secondary)" }}>Decoded Telemetry Value:</span>
                            <span style={{ fontWeight: "800", color: "var(--accent-green)", fontFamily: "var(--font-mono)" }}>
                              {hoveredParamInfo.value !== null ? hoveredParamInfo.value.toFixed(3) : "---"} {hoveredParamInfo.unit}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div style={{ padding: "20px 10px", textAlign: "center", color: "var(--text-muted)", fontSize: "0.75rem", fontStyle: "italic" }}>
                          Hover over any colored byte in the Hex Monitor grid to view real-time parameter parsing logic and details.
                        </div>
                      )}
                    </div>

                    <div className="glass-card-aerospace" style={{ padding: "16px", flex: 1, display: "flex", flexDirection: "column" }}>
                      <div className="aerospace-card-header">
                        <span className="aerospace-card-title"><Terminal size={14} /> GROUND STATION EVENTS LOG</span>
                      </div>
                      <div style={{ flex: 1, background: "#05070c", border: "1px solid var(--border-color)", borderRadius: "6px", padding: "12px", fontFamily: "var(--font-mono)", fontSize: "0.72rem", overflowY: "auto", minHeight: "130px", maxHeight: "200px" }}>
                        {consoleLogs.map((log, idx) => {
                          let col = "var(--text-secondary)";
                          if (log.type === "success") col = "var(--accent-green)";
                          if (log.type === "error") col = "var(--accent-red)";
                          if (log.type === "info") col = "var(--accent-cyan)";

                          return (
                            <div key={idx} style={{ marginBottom: "6px", color: col, borderBottom: "1px solid rgba(255,255,255,0.02)", paddingBottom: "4px" }}>
                              <span style={{ color: "var(--text-muted)" }}>[{new Date(log.timestamp).toLocaleTimeString()}]</span> {log.text || `RAW PACKET INJECTED: ${log.rawBytes}`}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* REPLAY SESSION TAB */}
            {activeTab === "replay_session" && (
              <div className="mission-dashboard-grid animate-fade-in" style={{ gridTemplateColumns: "1.2fr 2fr", gap: "16px" }}>
                <div className="glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "16px" }}>
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><History size={16} /> REPLAY SESSION CONTROL</span>
                  </div>

                  <div className="form-group">
                    <label style={{ color: "var(--text-secondary)", fontSize: "0.7rem", marginBottom: "8px" }}>SELECT TELEMETRY LOG FILE (.CSV, .TXT)</label>
                    <div style={{ position: "relative", overflow: "hidden", display: "inline-block", width: "100%" }}>
                      <input
                        type="file"
                        accept=".csv,.txt"
                        onChange={handleCSVUpload}
                        style={{ fontSize: "0.8rem", width: "100%", background: "rgba(255,255,255,0.02)", border: "1px solid var(--border-color)", borderRadius: "4px", padding: "8px", cursor: "pointer" }}
                      />
                    </div>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)" }}>OR PLAYBACK SIMULATED FLIGHT</div>
                    <button
                      className="btn"
                      onClick={handleLoadSimulationFlightLog}
                      style={{ padding: "8px", fontSize: "0.72rem", border: "1px solid var(--accent-cyan)", background: "rgba(6, 182, 212, 0.05)", color: "var(--accent-cyan)", cursor: "pointer" }}
                    >
                      LOAD SAMPLE descent FLIGHT PROFILE
                    </button>
                  </div>

                  {replayData.length > 0 && (
                    <div style={{ padding: "12px", background: "rgba(34, 197, 94, 0.05)", border: "1px solid rgba(34, 197, 94, 0.15)", borderRadius: "6px" }}>
                      <div style={{ fontSize: "0.75rem", fontWeight: "700", color: "var(--accent-green)" }}>FLIGHT PROFILE LOADED</div>
                      <div style={{ fontSize: "0.7rem", color: "var(--text-secondary)", marginTop: "4px" }}>
                        Source: {replayFile ? replayFile.name : "Atmospheric Descent Simulation"}<br />
                        Total Rows: {replayData.length} records
                      </div>
                    </div>
                  )}

                  <div style={{ borderTop: "1px solid var(--border-color)", paddingTop: "14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                      <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Playback Status</span>
                      <span style={{ fontSize: "0.75rem", fontWeight: "700", color: isReplaying ? "var(--accent-green)" : "var(--accent-orange)" }}>
                        {isReplaying ? "PLAYING" : "PAUSED"}
                      </span>
                    </div>

                    <div style={{ display: "flex", gap: "10px", marginBottom: "14px" }}>
                      <button
                        className="btn btn-success"
                        disabled={replayData.length === 0}
                        onClick={() => setIsReplaying(true)}
                        style={{ flex: 1, padding: "8px", fontSize: "0.75rem", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", cursor: "pointer" }}
                      >
                        <Play size={12} fill="black" /> PLAY
                      </button>
                      <button
                        className="btn btn-danger"
                        disabled={!isReplaying}
                        onClick={() => setIsReplaying(false)}
                        style={{ flex: 1, padding: "8px", fontSize: "0.75rem", display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", cursor: "pointer" }}
                      >
                        <Square size={12} fill="white" /> PAUSE
                      </button>
                      <button
                        className="btn btn-secondary"
                        disabled={replayData.length === 0}
                        onClick={() => {
                          setIsReplaying(false);
                          setReplayIndex(0);
                          if (replayData[0]) setLatestPacket(replayData[0]);
                        }}
                        style={{ padding: "8px", fontSize: "0.75rem", cursor: "pointer" }}
                      >
                        RESET
                      </button>
                    </div>

                    <div className="form-group">
                      <label style={{ fontSize: "0.7rem", color: "var(--text-secondary)" }}>PLAYBACK REFRESH RATE</label>
                      <select
                        className="select-field"
                        value={replaySpeed}
                        onChange={(e) => setReplaySpeed(parseInt(e.target.value))}
                        style={{ fontSize: "0.8rem", padding: "6px", cursor: "pointer" }}
                      >
                        <option value="1000">1 Hz (Normal Realtime)</option>
                        <option value="500">2 Hz (Fast)</option>
                        <option value="200">5 Hz (Very Fast)</option>
                        <option value="100">10 Hz (High Frequency)</option>
                      </select>
                    </div>
                  </div>
                </div>

                <div className="glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", justifyItems: "stretch" }}>
                  <div className="aerospace-card-header" style={{ marginBottom: "6px" }}>
                    <span className="aerospace-card-title"><Activity size={16} /> REPLAY STREAM INDICATORS</span>
                    <span style={{ fontSize: "0.75rem", fontFamily: "var(--font-mono)", color: "var(--accent-cyan)" }}>
                      FRAME: {replayIndex + 1} / {replayData.length || 1}
                    </span>
                  </div>

                  {/* Playback Profile Mini Graph */}
                  <div style={{ height: "120px", width: "100%", background: "rgba(0,0,0,0.2)", border: "1px solid var(--border-color)", borderRadius: "6px", padding: "8px", marginBottom: "12px", display: "flex", flexDirection: "column" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                      <span style={{ fontSize: "0.62rem", color: "var(--text-muted)", textTransform: "uppercase" }}>Playback Profile Curve</span>
                      <select
                        value={selectedReplayParam}
                        onChange={(e) => setSelectedReplayParam(e.target.value)}
                        style={{ fontSize: "0.62rem", padding: "2px 4px", border: "1px solid rgba(255,255,255,0.08)", background: "rgba(0,0,0,0.3)", color: "#fff", cursor: "pointer" }}
                      >
                        {config.parameters.filter(p => p.mode !== "ignore").map(p => (
                          <option key={p.name} value={p.name}>{p.name.replace(/_/g, " ")}</option>
                        ))}
                      </select>
                    </div>
                    <div style={{ flex: 1, minHeight: "60px" }}>
                      <ReplayPlaybackChart
                        data={replayData}
                        currentIndex={replayIndex}
                        paramName={selectedReplayParam}
                        color={getParamColor(selectedReplayParam).hex}
                      />
                    </div>
                  </div>

                  <div style={{ margin: "5px 0 15px 0" }}>
                    <input
                      type="range"
                      min="0"
                      max={replayData.length > 0 ? replayData.length - 1 : 0}
                      value={replayIndex}
                      onChange={(e) => {
                        const idx = parseInt(e.target.value);
                        setReplayIndex(idx);
                        if (replayData[idx]) {
                          setLatestPacket(replayData[idx]);
                        }
                      }}
                      disabled={replayData.length === 0}
                      style={{ width: "100%", accentColor: "var(--accent-cyan)", cursor: "pointer" }}
                    />
                  </div>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", flex: 1, overflowY: "auto", maxHeight: "180px" }}>
                    {config.parameters.filter(p => p.mode !== "ignore").map(p => {
                      const val = latestPacket?.values?.[p.name];
                      const color = getParamColor(p.name);
                      return (
                        <div key={p.name} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 12px", background: "rgba(255,255,255,0.02)", borderLeft: `2px solid ${color.hex}`, borderRadius: "4px" }}>
                          <span style={{ fontSize: "0.75rem", color: "var(--text-secondary)" }}>{p.name.replace(/_/g, ' ')}</span>
                          <span style={{ fontSize: "0.85rem", fontWeight: "700", fontFamily: "var(--font-mono)" }}>
                            {val !== undefined && val !== null ? (typeof val === 'number' ? val.toFixed(2) : val) : "---"} {p.unit}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* SENSOR/GPS TABLE VIEW */}
            {activeTab === "gps_table" && (
              <div className="mission-dashboard-grid animate-fade-in" style={{ gridTemplateColumns: "1fr", gap: "16px" }}>
                <div className="col-12 glass-card-aerospace" style={{ display: "flex", flexDirection: "column", height: "550px" }}>
                  <div className="aerospace-card-header" style={{ justifyContent: "space-between" }}>
                    <span className="aerospace-card-title"><Database size={16} /> SENSOR/GPS TELEMETRY DATA LOG</span>
                    <span style={{ fontSize: "0.7rem", color: "var(--text-muted)" }}>Total Packets: {fullFlightHistoryRef.current.length}</span>
                  </div>
                  
                  <div style={{ flex: 1, overflow: "auto", marginTop: "12px" }}>
                    <table style={{ width: "100%", fontSize: "0.75rem", borderCollapse: "collapse", textAlign: "left" }}>
                      <thead>
                        <tr style={{ background: "rgba(255, 255, 255, 0.03)", borderBottom: "1px solid rgba(255,255,255,0.08)", position: "sticky", top: 0, zIndex: 1 }}>
                          <th style={{ padding: "10px" }}>Packet #</th>
                          <th style={{ padding: "10px" }}>Time (UTC)</th>
                          {config.parameters.filter(p => p.mode !== "ignore").map(p => (
                            <th key={p.name} style={{ padding: "10px" }}>{p.name.replace(/_/g, " ")} {p.unit ? `(${p.unit})` : ""}</th>
                          ))}
                          {config.parameters.some(p => p.name.toLowerCase().includes("pressure")) && (
                            <th style={{ padding: "10px" }}>Computed Alt (m)</th>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {fullFlightHistoryRef.current.length === 0 ? (
                          <tr>
                            <td colSpan={config.parameters.filter(p => p.mode !== "ignore").length + 3} style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)" }}>No telemetry data recorded yet. Start data stream to populate.</td>
                          </tr>
                        ) : (
                          fullFlightHistoryRef.current.slice().reverse().map((pkt, idx) => {
                            const index = fullFlightHistoryRef.current.length - idx;
                            const timeVal = findParamValue(pkt.values, ["Time_Inst", "time", "t"]);
                            let timeStr = "---";
                            if (timeVal !== null) {
                              timeStr = `${Math.floor(timeVal / 3600).toString().padStart(2, '0')}:${Math.floor((timeVal % 3600) / 60).toString().padStart(2, '0')}:${(timeVal % 60).toString().padStart(2, '0')}`;
                            } else {
                              timeStr = new Date(pkt.timestamp).toLocaleTimeString();
                            }

                            const activeParams = config.parameters.filter(p => p.mode !== "ignore");
                            const pressVal = findParamValue(pkt.values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]);
                            const alt = pressVal !== null ? -8000.0 * Math.log(Math.max(1, pressVal) / 1013.25) : null;

                            return (
                              <tr key={idx} style={{ 
                                borderBottom: "1px solid rgba(255, 255, 255, 0.02)", 
                                background: idx === 0 ? "rgba(6, 182, 212, 0.05)" : "transparent",
                                color: idx === 0 ? "var(--accent-cyan)" : "inherit"
                              }}>
                                <td style={{ padding: "8px 10px", fontWeight: "700" }}>#{index}</td>
                                <td style={{ padding: "8px 10px" }}>{timeStr}</td>
                                {activeParams.map(p => {
                                  const val = pkt.values[p.name];
                                  return (
                                    <td key={p.name} style={{ padding: "8px 10px" }}>
                                      {val !== undefined && val !== null ? (p.dataType.startsWith("float") ? val.toFixed(2) : Math.round(val)) : "---"}
                                    </td>
                                  );
                                })}
                                {config.parameters.some(p => p.name.toLowerCase().includes("pressure")) && (
                                  <td style={{ padding: "8px 10px" }}>{alt !== null ? alt.toFixed(1) : "---"}</td>
                                )}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* PROFILE TABLE VIEW */}
            {activeTab === "profile_table" && (
              <div className="mission-dashboard-grid animate-fade-in" style={{ gridTemplateColumns: "1fr", gap: "16px" }}>
                <div className="col-12 glass-card-aerospace" style={{ display: "flex", flexDirection: "column", height: "550px" }}>
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><SlidersHorizontal size={16} /> STANDARD PRESSURE LEVELS METEOROLOGICAL PROFILE</span>
                  </div>
                  
                  <div style={{ flex: 1, overflow: "auto", marginTop: "12px" }}>
                    <table style={{ width: "100%", fontSize: "0.75rem", borderCollapse: "collapse", textAlign: "left" }}>
                      <thead>
                        <tr style={{ background: "rgba(255, 255, 255, 0.03)", borderBottom: "1px solid rgba(255,255,255,0.08)", position: "sticky", top: 0, zIndex: 1 }}>
                          <th style={{ padding: "10px" }}>Pressure Level</th>
                          <th style={{ padding: "10px" }}>Standard Altitude</th>
                          <th style={{ padding: "10px" }}>Recorded Altitude</th>
                          <th style={{ padding: "10px" }}>Dry Temp (°C)</th>
                          <th style={{ padding: "10px" }}>Wet Temp (°C)</th>
                          <th style={{ padding: "10px" }}>Dewpoint (°C)</th>
                          <th style={{ padding: "10px" }}>Humidity (%)</th>
                          <th style={{ padding: "10px" }}>Wind Vector</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          const stdLevels = [
                            { p: 1000, h: 110 },
                            { p: 925,  h: 800 },
                            { p: 850,  h: 1500 },
                            { p: 700,  h: 3000 },
                            { p: 500,  h: 5600 },
                            { p: 400,  h: 7200 },
                            { p: 300,  h: 9200 },
                            { p: 250,  h: 10400 },
                            { p: 200,  h: 11800 },
                            { p: 150,  h: 13600 },
                            { p: 100,  h: 16200 },
                            { p: 50,   h: 20600 },
                            { p: 10,   h: 31000 }
                          ];

                          const history = fullFlightHistoryRef.current;

                          return stdLevels.map((lvl) => {
                            let bestPkt = null;
                            let minDiff = Infinity;

                            history.forEach((pkt) => {
                               const pVal = findParamValue(pkt.values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]);
                               if (pVal !== undefined && pVal !== null) {
                                 const diff = Math.abs(pVal - lvl.p);
                                 if (diff < minDiff) {
                                   minDiff = diff;
                                   bestPkt = pkt;
                                 }
                               }
                             });

                             const isMatched = bestPkt && minDiff < 40;

                             if (!isMatched) {
                               return (
                                 <tr key={lvl.p} style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.02)" }}>
                                   <td style={{ padding: "8px 10px", fontWeight: "700" }}>{lvl.p} hPa</td>
                                   <td style={{ padding: "8px 10px", color: "var(--text-muted)" }}>~{lvl.h} m</td>
                                   <td colSpan="6" style={{ padding: "8px 10px", color: "var(--text-muted)", fontStyle: "italic" }}>PENDING SOUNDING ASCENT...</td>
                                 </tr>
                               );
                             }

                             const pVal = findParamValue(bestPkt.values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]) || 1013.25;
                             const alt = -8000.0 * Math.log(Math.max(1, pVal) / 1013.25);
                             const dry = findParamValue(bestPkt.values, ["Dry_Bulb_Temp", "DryTemp", "Temperature", "T"]);
                             const wet = findParamValue(bestPkt.values, ["Wet_Bulb_Temp", "WetTemp", "Wet"]);
                             const rh = findParamValue(bestPkt.values, ["Relative_Humidity", "rh", "humidity"]);
                             const speed = findParamValue(bestPkt.values, ["Speed", "ws", "WindSpeed"]);
                             const dir = findParamValue(bestPkt.values, ["Direction", "wd", "WindDir"]);

                            let dew = "---";
                            if (dry !== undefined && rh !== undefined) {
                              const a = 17.27;
                              const b = 237.7;
                              const alpha = ((a * dry) / (b + dry)) + Math.log(rh / 100);
                              dew = ((b * alpha) / (a - alpha)).toFixed(1);
                            }

                            return (
                              <tr key={lvl.p} style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.02)" }}>
                                <td style={{ padding: "8px 10px", fontWeight: "700", color: "var(--accent-cyan)" }}>{lvl.p} hPa</td>
                                <td style={{ padding: "8px 10px", color: "var(--text-muted)" }}>~{lvl.h} m</td>
                                <td style={{ padding: "8px 10px", fontWeight: "700" }}>{alt.toFixed(0)} m</td>
                                <td style={{ padding: "8px 10px", color: "var(--accent-red)" }}>{dry !== undefined ? `${dry.toFixed(1)}°C` : "---"}</td>
                                <td style={{ padding: "8px 10px", color: "#3b82f6" }}>{wet !== undefined ? `${wet.toFixed(1)}°C` : "---"}</td>
                                <td style={{ padding: "8px 10px", color: "#a78bfa" }}>{dew}°C</td>
                                <td style={{ padding: "8px 10px" }}>{rh !== undefined ? `${rh.toFixed(1)}%` : "---"}</td>
                                <td style={{ padding: "8px 10px" }}>{speed !== undefined ? `${speed.toFixed(1)} m/s @ ${dir?.toFixed(0)}°` : "---"}</td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* ASCENT SUMMARY VIEW */}
            {activeTab === "ascent_summary" && (
              <div className="mission-dashboard-grid animate-fade-in" style={{ gridTemplateColumns: "repeat(3, 1fr)", gap: "16px" }}>
                {(() => {
                  const history = fullFlightHistoryRef.current;
                  let maxAlt = 0;
                  let durationStr = "00:00";
                  let ascentRate = 0.0;
                  let freezingLvl = "PENDING";
                  let tropopauseLvl = "PENDING";
                  let burstStatus = "STANDBY";
                  let burstAlt = 0;

                  if (history.length > 0) {
                    const startSec = findParamValue(history[0].values, ["Time_Inst", "time", "t"]) || 0;
                    const latestSec = findParamValue(history[history.length - 1].values, ["Time_Inst", "time", "t"]) || startSec;
                    const diffSec = latestSec - startSec;
                    const mins = Math.floor(diffSec / 60).toString().padStart(2, '0');
                    const secs = (diffSec % 60).toString().padStart(2, '0');
                    durationStr = `${mins}:${secs}`;

                    let minTemp = Infinity;
                    let tropoAlt = 0;
                    let freezeAlt = 0;
                    let foundFreeze = false;

                    history.forEach((pkt) => {
                      const pVal = findParamValue(pkt.values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]) || 1013.25;
                      const alt = -8000.0 * Math.log(Math.max(1, pVal) / 1013.25);
                      const dry = findParamValue(pkt.values, ["Dry_Bulb_Temp", "DryTemp", "Temperature", "T"]);

                      if (alt > maxAlt) maxAlt = alt;

                      if (alt > 500 && dry !== undefined && dry !== null && dry < 0 && !foundFreeze) {
                        freezeAlt = alt;
                        foundFreeze = true;
                      }

                      if (alt > 8000 && dry !== undefined && dry !== null && dry < minTemp) {
                        minTemp = dry;
                        tropoAlt = alt;
                      }
                    });

                    freezingLvl = foundFreeze ? `${freezeAlt.toFixed(0)} m` : "PENDING (NOT REACHED)";
                    tropopauseLvl = tropoAlt > 0 ? `${tropoAlt.toFixed(0)} m (${minTemp.toFixed(1)}°C)` : "PENDING (NOT REACHED)";

                    if (history.length > 10) {
                      const latestPkt = history[history.length - 1];
                      const prevPkt = history[history.length - 10];
                      const latestPVal = findParamValue(latestPkt.values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]) || 1013.25;
                      const prevPVal = findParamValue(prevPkt.values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]) || 1013.25;
                      const latestAlt = -8000.0 * Math.log(Math.max(1, latestPVal) / 1013.25);
                      const prevAlt = -8000.0 * Math.log(Math.max(1, prevPVal) / 1013.25);
                      ascentRate = (latestAlt - prevAlt) / 10.0;
                      if (ascentRate < -50) ascentRate = 0;
                    }

                    if (maxAlt > 5000) {
                      const currentPVal = findParamValue(history[history.length - 1].values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]) || 1013.25;
                      const currentAlt = -8000.0 * Math.log(Math.max(1, currentPVal) / 1013.25);
                      if (maxAlt - currentAlt > 200) {
                        burstStatus = "BURST DETECTED";
                        burstAlt = maxAlt;
                      } else {
                        burstStatus = "ACTIVE ASCENT";
                      }
                    } else if (status.isCapturing) {
                      burstStatus = "LAUNCHED";
                    }
                  }

                  return (
                    <>
                      <div className="col-4 glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "8px" }}>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-secondary)", fontWeight: "600" }}>ASCENT STATE</span>
                        <div style={{ fontSize: "1.6rem", fontWeight: "800", color: burstStatus === "BURST DETECTED" ? "var(--accent-red)" : "var(--accent-green)", fontFamily: "var(--font-mono)" }}>
                          {burstStatus}
                        </div>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>
                          {burstAlt > 0 ? `Burst occurred at ${burstAlt.toFixed(0)} meters` : "Balloon is rising normally"}
                        </span>
                      </div>

                      <div className="col-4 glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "8px" }}>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-secondary)", fontWeight: "600" }}>ASCENT VELOCITY (VERTICAL)</span>
                        <div style={{ fontSize: "1.6rem", fontWeight: "800", color: "#fff", fontFamily: "var(--font-mono)" }}>
                          {ascentRate.toFixed(2)} m/s
                        </div>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>Standard balloons rise at 4 - 6 m/s</span>
                      </div>

                      <div className="col-4 glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "8px" }}>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-secondary)", fontWeight: "600" }}>MAX ALTITUDE</span>
                        <div style={{ fontSize: "1.6rem", fontWeight: "800", color: "var(--accent-cyan)", fontFamily: "var(--font-mono)" }}>
                          {maxAlt.toFixed(1)} m
                        </div>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>Current peak altitude reached</span>
                      </div>

                      <div className="col-6 glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "8px" }}>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-secondary)", fontWeight: "600" }}>FREEZING HEIGHT (0°C ALTITUDE)</span>
                        <div style={{ fontSize: "1.4rem", fontWeight: "800", color: "#a78bfa", fontFamily: "var(--font-mono)" }}>
                          {freezingLvl}
                        </div>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>Height at which dry bulb temperature falls below 0.0°C</span>
                      </div>

                      <div className="col-6 glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "8px" }}>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-secondary)", fontWeight: "600" }}>TROPOPAUSE BOUNDARY</span>
                        <div style={{ fontSize: "1.4rem", fontWeight: "800", color: "var(--accent-orange)", fontFamily: "var(--font-mono)" }}>
                          {tropopauseLvl}
                        </div>
                        <span style={{ fontSize: "0.65rem", color: "var(--text-muted)" }}>Lapse rate inversion boundary (typically min temperature point)</span>
                      </div>

                      <div className="col-12 glass-card-aerospace" style={{ padding: "16px", display: "flex", flexDirection: "column", gap: "10px" }}>
                        <div className="aerospace-card-header">
                          <span className="aerospace-card-title">FLIGHT SUMMARY METRICS</span>
                        </div>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "12px" }}>
                          <div style={{ background: "rgba(255,255,255,0.01)", padding: "10px", borderRadius: "4px" }}>
                            <div style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>ELAPSED TIME</div>
                            <div style={{ fontSize: "1.1rem", fontWeight: "700", fontFamily: "var(--font-mono)", color: "#fff" }}>{durationStr}</div>
                          </div>
                          <div style={{ background: "rgba(255,255,255,0.01)", padding: "10px", borderRadius: "4px" }}>
                            <div style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>PACKETS LOGGED</div>
                            <div style={{ fontSize: "1.1rem", fontWeight: "700", fontFamily: "var(--font-mono)", color: "#fff" }}>{history.length}</div>
                          </div>
                          <div style={{ background: "rgba(255,255,255,0.01)", padding: "10px", borderRadius: "4px" }}>
                            <div style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>CURRENT BEARING</div>
                            <div style={{ fontSize: "1.1rem", fontWeight: "700", fontFamily: "var(--font-mono)", color: "#fff" }}>{history[history.length - 1] ? (findParamValue(history[history.length - 1].values, ["Direction", "WindDir", "wd", "dir"])?.toFixed(0) || "---") : "---"}°</div>
                          </div>
                          <div style={{ background: "rgba(255,255,255,0.01)", padding: "10px", borderRadius: "4px" }}>
                            <div style={{ fontSize: "0.6rem", color: "var(--text-muted)" }}>CURRENT WIND</div>
                            <div style={{ fontSize: "1.1rem", fontWeight: "700", fontFamily: "var(--font-mono)", color: "#fff" }}>{history[history.length - 1] ? (findParamValue(history[history.length - 1].values, ["Speed", "WindSpeed", "ws", "vel"])?.toFixed(1) || "---") : "---"} m/s</div>
                          </div>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            {/* WEATHER MESSAGE VIEW */}
            {activeTab === "weather_message" && (
              <div className="mission-dashboard-grid animate-fade-in" style={{ gridTemplateColumns: "1fr", gap: "16px" }}>
                <div className="col-12 glass-card-aerospace" style={{ display: "flex", flexDirection: "column", height: "550px" }}>
                  <div className="aerospace-card-header" style={{ justifyContent: "space-between" }}>
                    <span className="aerospace-card-title"><FileText size={16} /> DRDO TELEMETRY WEATHER MESSAGE DISPATCH</span>
                    <button className="btn btn-primary" style={{ padding: "4px 12px", fontSize: "0.75rem" }} onClick={() => {
                      const text = document.getElementById("weather_dispatch_box")?.value;
                      if (text) {
                        navigator.clipboard.writeText(text);
                        addConsoleLog("Weather message copied to clipboard!", "success");
                      }
                    }}>
                      COPY DISPATCH
                    </button>
                  </div>
                  
                  <div style={{ flex: 1, marginTop: "12px", display: "flex" }}>
                    <textarea 
                      id="weather_dispatch_box"
                      readOnly
                      style={{ 
                        flex: 1, 
                        background: "rgba(10, 14, 23, 0.75)", 
                        border: "1px solid var(--border-color)", 
                        borderRadius: "4px", 
                        padding: "16px", 
                        color: "var(--accent-green)", 
                        fontFamily: "var(--font-mono)", 
                        fontSize: "0.75rem", 
                        lineHeight: "1.5",
                        resize: "none"
                      }}
                      value={(() => {
                        const history = fullFlightHistoryRef.current;
                        if (history.length === 0) {
                          return "NO TELEMETRY RECORDED. START INGESTION TO COMPILATE METEOROLOGICAL DISPATCH.";
                        }
                        
                        let maxAlt = 0;
                        let minTemp = Infinity;
                        let tropoAlt = 0;
                        let freezeAlt = 0;
                        let foundFreeze = false;
                        
                        history.forEach((pkt) => {
                          const pVal = findParamValue(pkt.values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]) || 1013.25;
                          const alt = -8000.0 * Math.log(Math.max(1, pVal) / 1013.25);
                          const dry = findParamValue(pkt.values, ["Dry_Bulb_Temp", "DryTemp", "Temperature", "T"]);
                          
                          if (alt > maxAlt) maxAlt = alt;
                          if (alt > 500 && dry !== undefined && dry !== null && dry < 0 && !foundFreeze) {
                            freezeAlt = alt;
                            foundFreeze = true;
                          }
                          if (alt > 8000 && dry !== undefined && dry !== null && dry < minTemp) {
                            minTemp = dry;
                            tropoAlt = alt;
                          }
                        });

                        const stdLevels = [1000, 925, 850, 700, 500, 400, 300, 200, 100];
                        let levelsText = "";
                        
                        stdLevels.forEach((lvl) => {
                          let bestPkt = null;
                          let minDiff = Infinity;
                          history.forEach((pkt) => {
                            const pVal = findParamValue(pkt.values, ["Pressure_hPa", "Pressure_IMU", "pressure", "p"]);
                            if (pVal !== undefined && pVal !== null) {
                              const diff = Math.abs(pVal - lvl);
                              if (diff < minDiff) {
                                minDiff = diff;
                                bestPkt = pkt;
                              }
                            }
                          });
                          
                          if (bestPkt && minDiff < 40) {
                            const dry = findParamValue(bestPkt.values, ["Dry_Bulb_Temp", "DryTemp", "Temperature", "T"])?.toFixed(1) || "N/A";
                            const rh = findParamValue(bestPkt.values, ["Relative_Humidity", "rh", "humidity"])?.toFixed(0) || "N/A";
                            const speed = findParamValue(bestPkt.values, ["Speed", "ws", "WindSpeed"])?.toFixed(1) || "N/A";
                            const dir = findParamValue(bestPkt.values, ["Direction", "wd", "WindDir"])?.toFixed(0) || "N/A";
                            levelsText += `${lvl.toString().padEnd(4)} HPA : TEMP=${dry.padEnd(5)} RH=${rh.padEnd(3)}% WIND=${speed}m/s @ ${dir}°\n`;
                          } else {
                            levelsText += `${lvl.toString().padEnd(4)} HPA : [PENDING DATA]\n`;
                          }
                        });

                        return `DRDO METEOROLOGICAL SOUNDING DISPATCH (TEMP/MET)
==================================================
STATION CODE       : UASS-01 (PXE GROUND STATION)
COMPILED TIME      : ${new Date().toLocaleString()}
sounding START     : ${new Date(history[0].timestamp).toLocaleTimeString()}
sounding DURATION  : ${Math.floor((history[history.length-1].values["Time_Inst"] - history[0].values["Time_Inst"])/60)} min ${Math.floor((history[history.length-1].values["Time_Inst"] - history[0].values["Time_Inst"])%60)} sec
BURST ALTITUDE     : ${maxAlt > 5000 ? `${maxAlt.toFixed(0)} meters` : "N/A (ACTIVE PROFILE)"}
--------------------------------------------------
STANDARD ISO-BARIC PRESSURE LEVELS PROFILE DATA:
--------------------------------------------------
${levelsText}--------------------------------------------------
MET SIGNIFICANT ENVIRONMENT DATA:
--------------------------------------------------
FREEZING HEIGHT (0°C) : ${foundFreeze ? `${freezeAlt.toFixed(0)} meters` : "N/A"}
TROPOPAUSE BOUNDARY   : ${tropoAlt > 0 ? `${tropoAlt.toFixed(0)} meters (T=${minTemp.toFixed(1)}°C)` : "N/A"}
MAX ALTITUDE REACHED  : ${maxAlt.toFixed(0)} meters
==================================================
DISPATCH COMPILED BY UASS AUTOMATED METEOROLOGICAL ENGINE`;
                      })()}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* RADAR TRACKING VIEW */}
            {activeTab === "radar_tracking" && (
              <div className="mission-dashboard-grid animate-fade-in" style={{ display: "flex", justifyContent: "center", alignItems: "center", minHeight: "680px" }}>
                <div className="col-12 glass-card-aerospace" style={{ 
                  display: "flex", 
                  flexDirection: "column", 
                  alignItems: "center", 
                  padding: "30px", 
                  maxWidth: "680px", 
                  margin: "20px auto",
                  background: "rgba(18, 24, 38, 0.4)",
                  border: "1px solid var(--border-color)",
                  borderRadius: "8px"
                }}>
                  <div className="aerospace-card-header" style={{ width: "100%", display: "flex", justifyContent: "center", borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: "12px", marginBottom: "20px" }}>
                    <span className="aerospace-card-title" style={{ fontSize: "0.95rem", letterSpacing: "0.05em", color: "var(--accent-cyan)", display: "flex", alignItems: "center", gap: "8px" }}>
                      <Compass size={18} /> BALLOON DRIFT RADAR TRACKING
                    </span>
                  </div>
                  
                  <div style={{ padding: "10px", background: "rgba(10, 14, 23, 0.75)", border: "1px solid rgba(6, 182, 212, 0.25)", borderRadius: "6px" }}>
                    <RadarWidget latestPacket={latestPacket} size={500} />
                  </div>
                  
                  <div style={{
                    fontSize: "0.75rem",
                    color: "var(--text-secondary)",
                    textAlign: "center",
                    marginTop: "20px",
                    lineHeight: "1.5",
                    maxWidth: "400px"
                  }}>
                    <strong style={{ color: "#fff", display: "block", marginBottom: "4px" }}>
                      Drift path (GPS-derived) — origin → current position
                    </strong>
                    <span style={{ color: "var(--text-muted)", fontSize: "0.65rem" }}>
                      Integrates live telemetry wind vectors (Speed & Direction) to compute horizontal displacement from the launch terminal location.
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* REAL-TIME GRAPHS ANALYSIS VIEW */}
            {activeTab === "realtime_analysis" && (
              <div className="mission-dashboard-grid animate-fade-in" style={{ gridTemplateColumns: "240px 1fr", gap: "16px", minHeight: "680px" }}>
                {/* Control Panel (Left) */}
                <div className="glass-card-aerospace" style={{ display: "flex", flexDirection: "column", gap: "16px", padding: "16px" }}>
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title" style={{ fontSize: "0.8rem", color: "var(--accent-cyan)" }}><Sliders size={14} /> GRAPH CONTROLS</span>
                  </div>

                  {/* Chart Format Selector */}
                  <div>
                    <label style={{ fontSize: "0.7rem", color: "var(--text-secondary)", fontWeight: "600", textTransform: "uppercase", display: "block", marginBottom: "8px" }}>Graph Format</label>
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      {[
                        { id: "line", label: "Line Chart", desc: "Smooth curves with point highlights" },
                        { id: "area", label: "Area Chart", desc: "Fading color gradients below lines" },
                        { id: "bar", label: "Bar Chart", desc: "Clustered columns for last values" },
                        { id: "scatter", label: "Scatter Plot", desc: "Discrete telemetry data points" }
                      ].map(t => (
                        <button
                          key={t.id}
                          onClick={() => setChartType(t.id)}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "flex-start",
                            padding: "8px 12px",
                            borderRadius: "4px",
                            background: chartType === t.id ? "rgba(6, 182, 212, 0.08)" : "rgba(255, 255, 255, 0.02)",
                            border: chartType === t.id ? "1px solid rgba(6, 182, 212, 0.3)" : "1px solid rgba(255, 255, 255, 0.05)",
                            cursor: "pointer",
                            textAlign: "left",
                            width: "100%",
                            transition: "all 0.2s ease"
                          }}
                        >
                          <span style={{ fontSize: "0.75rem", fontWeight: "700", color: chartType === t.id ? "var(--accent-cyan)" : "#fff" }}>{t.label}</span>
                          <span style={{ fontSize: "0.6rem", color: "var(--text-muted)", marginTop: "2px" }}>{t.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Axis Mode Selector */}
                  <div>
                    <label style={{ fontSize: "0.7rem", color: "var(--text-secondary)", fontWeight: "600", textTransform: "uppercase", display: "block", marginBottom: "8px" }}>Y-Axis Scale Mode</label>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        onClick={() => setYAxisMode("normalized")}
                        style={{
                          flex: 1,
                          padding: "6px",
                          fontSize: "0.65rem",
                          fontWeight: "700",
                          borderRadius: "4px",
                          background: yAxisMode === "normalized" ? "rgba(6, 182, 212, 0.08)" : "rgba(255,255,255,0.02)",
                          border: yAxisMode === "normalized" ? "1px solid rgba(6, 182, 212, 0.3)" : "1px solid rgba(255,255,255,0.05)",
                          color: yAxisMode === "normalized" ? "var(--accent-cyan)" : "var(--text-secondary)",
                          cursor: "pointer"
                        }}
                      >
                        Normalized %
                      </button>
                      <button
                        onClick={() => setYAxisMode("shared")}
                        style={{
                          flex: 1,
                          padding: "6px",
                          fontSize: "0.65rem",
                          fontWeight: "700",
                          borderRadius: "4px",
                          background: yAxisMode === "shared" ? "rgba(6, 182, 212, 0.08)" : "rgba(255,255,255,0.02)",
                          border: yAxisMode === "shared" ? "1px solid rgba(6, 182, 212, 0.3)" : "1px solid rgba(255,255,255,0.05)",
                          color: yAxisMode === "shared" ? "var(--accent-cyan)" : "var(--text-secondary)",
                          cursor: "pointer"
                        }}
                      >
                        Shared Range
                      </button>
                    </div>
                  </div>

                  {/* Historical Data Limit Selector */}
                  <div>
                    <label style={{ fontSize: "0.7rem", color: "var(--text-secondary)", fontWeight: "600", textTransform: "uppercase", display: "block", marginBottom: "8px" }}>X-Axis Limit</label>
                    <select
                      value={analysisDataLimit}
                      onChange={(e) => setAnalysisDataLimit(parseInt(e.target.value))}
                      style={{
                        width: "100%",
                        padding: "6px 8px",
                        fontSize: "0.75rem",
                        background: "rgba(10, 14, 23, 0.8)",
                        border: "1px solid var(--border-color)",
                        borderRadius: "4px",
                        color: "#fff",
                        cursor: "pointer"
                      }}
                    >
                      <option value="15">Last 15 seconds</option>
                      <option value="30">Last 30 seconds</option>
                      <option value="50">Last 50 seconds</option>
                      <option value="100">Last 100 seconds</option>
                      <option value="200">Last 200 seconds</option>
                    </select>
                  </div>
                </div>

                {/* Right Chart & Parameter Selection Grid */}
                <div style={{ display: "flex", flexDirection: "column", gap: "16px", flex: 1, overflow: "hidden" }}>
                  {/* Parameter Selection Cards */}
                  <div className="glass-card-aerospace" style={{ padding: "12px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                      <span style={{ fontSize: "0.7rem", color: "var(--text-secondary)", fontWeight: "700", textTransform: "uppercase" }}>SELECT PARAMETERS TO GRAPH</span>
                      <div style={{ display: "flex", gap: "10px" }}>
                        <button
                          onClick={() => {
                            const allOn = {};
                            config.parameters.forEach(p => { if(p.mode !== "ignore") allOn[p.name] = true; });
                            setSelectedAnalysisParams(allOn);
                          }}
                          style={{ background: "none", border: "none", color: "var(--accent-cyan)", fontSize: "0.65rem", fontWeight: "700", cursor: "pointer" }}
                        >
                          Select All
                        </button>
                        <button
                          onClick={() => setSelectedAnalysisParams({})}
                          style={{ background: "none", border: "none", color: "var(--accent-red)", fontSize: "0.65rem", fontWeight: "700", cursor: "pointer" }}
                        >
                          Clear All
                        </button>
                      </div>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: "8px" }}>
                      {config.parameters.filter(p => p.mode !== "ignore").map(p => {
                        const isChecked = !!selectedAnalysisParams[p.name];
                        const color = getParamColor(p.name);
                        return (
                          <label
                            key={p.name}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "6px",
                              padding: "6px 8px",
                              borderRadius: "4px",
                              background: isChecked ? `rgba(${color.rgb}, 0.08)` : "rgba(255,255,255,0.01)",
                              border: isChecked ? `1px solid rgba(${color.rgb}, 0.3)` : "1px solid rgba(255,255,255,0.04)",
                              cursor: "pointer",
                              userSelect: "none"
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                setSelectedAnalysisParams(prev => ({
                                  ...prev,
                                  [p.name]: e.target.checked
                                }));
                              }}
                              style={{ accentColor: color.hex, cursor: "pointer" }}
                            />
                            <span style={{ fontSize: "0.7rem", fontWeight: "600", color: isChecked ? "#fff" : "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {p.name.replaceAll("_", " ")}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Main Large Chart Canvas */}
                  <div className="glass-card-aerospace" style={{ display: "flex", flexDirection: "column", height: "550px", flex: 1, padding: "16px" }}>
                    <div className="aerospace-card-header" style={{ marginBottom: "12px" }}>
                      <span className="aerospace-card-title"><Activity size={16} /> LARGE REAL-TIME METEOROLOGICAL PARAMETERS SCANNER</span>
                    </div>

                    <div style={{ flex: 1, padding: "10px", background: "rgba(10, 14, 23, 0.75)", border: "1px solid var(--border-color)", borderRadius: "4px", display: "flex", justifyContent: "center", alignItems: "center", position: "relative" }}>
                      <canvas ref={analysisCanvasRef} style={{ width: "100%", height: "100%", display: "block" }} />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* EXPORT VIEW */}
            {activeTab === "export" && (
              <div className="config-grid-layout animate-fade-in" style={{ gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
                <div className="glass-card-aerospace" style={{ padding: "16px", overflow: "visible" }}>
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><Download size={16} /> EXPORT FRAME STRUCTURE CONFIGURATION</span>
                  </div>
                  <p style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginBottom: "16px", lineHeight: "1.4" }}>
                    Export the current binary frame offsets, scale factors, units, and layout as a JSON, text layout, CSV, Excel, or PDF document. This allows you to restore or document the packet frame template.
                  </p>

                  {/* Dropdown for Frame Config */}
                  <div className="export-dropdown-container" style={{ width: "100%" }}>
                    <button
                      className="btn btn-primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveDropdown(activeDropdown === "export_config" ? null : "export_config");
                      }}
                      style={{ width: "100%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
                    >
                      DOWNLOAD FRAME CONFIG <ChevronDown size={14} />
                    </button>
                    {activeDropdown === "export_config" && (
                      <div className="export-dropdown-menu align-left" style={{ width: "100%" }}>
                        <button className="export-dropdown-item" onClick={() => {
                          const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(config, null, 2));
                          const downloadAnchor = document.createElement('a');
                          downloadAnchor.setAttribute("href", dataStr);
                          downloadAnchor.setAttribute("download", "uass_frame_config.json");
                          document.body.appendChild(downloadAnchor);
                          downloadAnchor.click();
                          downloadAnchor.remove();
                          addConsoleLog("Exported frame configuration JSON file.", "success");
                          setActiveDropdown(null);
                        }}>
                          <Cpu size={14} style={{ color: '#fbbf24' }} /> Export as JSON (Restore File)
                        </button>
                        <button className="export-dropdown-item" onClick={() => {
                          const txt = generateFrameConfigTXT(config);
                          downloadTextFile(txt, "uass_frame_config.txt", "text/plain");
                          addConsoleLog("Exported frame configuration TXT file.", "success");
                          setActiveDropdown(null);
                        }}>
                          <FileText size={14} /> Export as TXT Layout
                        </button>
                        <button className="export-dropdown-item" onClick={() => {
                          exportFrameConfigAsCSV(config);
                          addConsoleLog("Exported frame configuration CSV file.", "success");
                          setActiveDropdown(null);
                        }}>
                          <Database size={14} style={{ color: '#3b82f6' }} /> Export as CSV File
                        </button>
                        <button className="export-dropdown-item" onClick={() => {
                          exportFrameConfigAsXLSX(config);
                          addConsoleLog("Exported frame configuration Excel file.", "success");
                          setActiveDropdown(null);
                        }}>
                          <Database size={14} style={{ color: '#10b981' }} /> Export as Excel Sheet (XLSX)
                        </button>
                        <button className="export-dropdown-item" onClick={() => {
                          exportFrameConfigAsPDF(config);
                          setActiveDropdown(null);
                        }}>
                          <FileText size={14} style={{ color: '#ef4444' }} /> Export as PDF Document
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="glass-card-aerospace" style={{ padding: "16px", overflow: "visible" }}>
                  <div className="aerospace-card-header">
                    <span className="aerospace-card-title"><Database size={16} /> DOWNLOAD RECORDED DATA LOGS</span>
                  </div>
                  <p style={{ fontSize: "0.75rem", color: "var(--text-secondary)", marginBottom: "16px", lineHeight: "1.4" }}>
                    Export the session's recorded telemetry points as a professional formatted document in CSV, TXT, Excel (XLSX), or PDF report layout.
                  </p>

                  {/* Dropdown for Telemetry Logs */}
                  <div className="export-dropdown-container" style={{ width: "100%" }}>
                    <button
                      className="btn btn-primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveDropdown(activeDropdown === "export_telemetry" ? null : "export_telemetry");
                      }}
                      style={{ width: "100%", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
                    >
                      DOWNLOAD TELEMETRY DATA <ChevronDown size={14} />
                    </button>
                    {activeDropdown === "export_telemetry" && (
                      <div className="export-dropdown-menu align-left" style={{ width: "100%" }}>
                        <button className="export-dropdown-item" onClick={() => {
                          const history = dataHistoryRef.current;
                          if (history && history.length > 0) {
                            exportTelemetryAsCSV(history);
                            addConsoleLog("Downloaded telemetry data log (CSV) successfully.", "success");
                          } else {
                            addConsoleLog("No telemetry log data available to export.", "error");
                          }
                          setActiveDropdown(null);
                        }}>
                          <Database size={14} style={{ color: '#3b82f6' }} /> Export as CSV File
                        </button>
                        <button className="export-dropdown-item" onClick={() => {
                          const history = dataHistoryRef.current;
                          if (history && history.length > 0) {
                            const txt = generateTXTContent(history);
                            downloadTextFile(txt, "uass_telemetry_data.txt", "text/plain");
                            addConsoleLog("Downloaded telemetry data log (TXT) successfully.", "success");
                          } else {
                            addConsoleLog("No telemetry log data available to export.", "error");
                          }
                          setActiveDropdown(null);
                        }}>
                          <FileText size={14} /> Export as TXT Report
                        </button>
                        <button className="export-dropdown-item" onClick={() => {
                          const history = dataHistoryRef.current;
                          if (history && history.length > 0) {
                            exportTelemetryAsXLSX(history);
                            addConsoleLog("Downloaded telemetry data log (Excel) successfully.", "success");
                          } else {
                            addConsoleLog("No telemetry log data available to export.", "error");
                          }
                          setActiveDropdown(null);
                        }}>
                          <Database size={14} style={{ color: '#10b981' }} /> Export as Excel Sheet (XLSX)
                        </button>
                        <button className="export-dropdown-item" onClick={() => {
                          const history = dataHistoryRef.current;
                          if (history && history.length > 0) {
                            exportTelemetryAsPDF(history);
                          } else {
                            addConsoleLog("No telemetry log data available to export.", "error");
                          }
                          setActiveDropdown(null);
                        }}>
                          <FileText size={14} style={{ color: '#ef4444' }} /> Export as PDF Report
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 5. DATA LOGGER VIEW */}
            {activeTab === "data_logger" && (
              <div className="col-12 glass-card-aerospace animate-fade-in" style={{ display: "flex", flexDirection: "column", gap: "16px", overflow: "visible" }}>
                <div className="aerospace-card-header">
                  <span className="aerospace-card-title"><Database size={16} /> Ground Station Telemetry Logs</span>
                  <div style={{ display: "flex", gap: "10px" }}>
                    {/* Export Dropdown for Data Logger */}
                    <div className="export-dropdown-container">
                      <button
                        className="btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveDropdown(activeDropdown === "data_logger" ? null : "data_logger");
                        }}
                        style={{ padding: "4px 10px", fontSize: "0.7rem", cursor: "pointer", display: "flex", alignItems: "center", gap: "4px" }}
                      >
                        Export <ChevronDown size={10} />
                      </button>
                      {activeDropdown === "data_logger" && (
                        <div className="export-dropdown-menu align-right" style={{ marginTop: "4px" }}>
                          <button className="export-dropdown-item" onClick={() => {
                            const history = dataHistoryRef.current;
                            if (history && history.length > 0) {
                              exportTelemetryAsCSV(history);
                              addConsoleLog("Exported current logs table as CSV", "success");
                            } else {
                              addConsoleLog("No telemetry data to export", "error");
                            }
                            setActiveDropdown(null);
                          }}>
                            <Database size={14} style={{ color: '#3b82f6' }} fill="none" /> Export as CSV
                          </button>
                          <button className="export-dropdown-item" onClick={() => {
                            const history = dataHistoryRef.current;
                            if (history && history.length > 0) {
                              const txt = generateTXTContent(history);
                              downloadTextFile(txt, "telemetry_logs.txt", "text/plain");
                              addConsoleLog("Exported current logs table as TXT", "success");
                            } else {
                              addConsoleLog("No telemetry data to export", "error");
                            }
                            setActiveDropdown(null);
                          }}>
                            <FileText size={14} /> Export as TXT
                          </button>
                          <button className="export-dropdown-item" onClick={() => {
                            const history = dataHistoryRef.current;
                            if (history && history.length > 0) {
                              exportTelemetryAsXLSX(history);
                              addConsoleLog("Exported current logs table as Excel (XLSX)", "success");
                            } else {
                              addConsoleLog("No telemetry data to export", "error");
                            }
                            setActiveDropdown(null);
                          }}>
                            <Database size={14} style={{ color: '#10b981' }} fill="none" /> Export as Excel (XLSX)
                          </button>
                          <button className="export-dropdown-item" onClick={() => {
                            const history = dataHistoryRef.current;
                            if (history && history.length > 0) {
                              exportTelemetryAsPDF(history);
                            } else {
                              addConsoleLog("No telemetry data to export", "error");
                            }
                            setActiveDropdown(null);
                          }}>
                            <FileText size={14} style={{ color: '#ef4444' }} /> Export as PDF Report
                          </button>
                        </div>
                      )}
                    </div>
                    <button
                      className="btn btn-secondary"
                      onClick={() => {
                        dataHistoryRef.current = [];
                        fullFlightHistoryRef.current = [];
                        setParamStats({});
                        setLatestPacket(null);
                        setStatus(prev => ({ ...prev, packetCount: 0 }));
                        addConsoleLog("Cleared telemetry log history", "info");
                      }}
                      style={{ padding: "4px 10px", fontSize: "0.7rem", cursor: "pointer", background: "rgba(239, 68, 68, 0.15)", border: "1px solid rgba(239, 68, 68, 0.3)", color: "var(--accent-red)" }}
                    >
                      Clear Logs
                    </button>
                  </div>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: "16px", flex: 1, minWidth: 0 }}>
                  {/* Left Column: Toggles */}
                  <div className="glass-card" style={{ padding: "14px", background: "rgba(18, 24, 38, 0.4)", display: "flex", flexDirection: "column", gap: "12px", height: "fit-content" }}>
                    <h4 style={{ fontSize: "0.75rem", fontWeight: "700", borderBottom: "1px solid var(--border-color)", paddingBottom: "6px" }}>COLUMN SELECTOR</h4>
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", overflowY: "auto", maxHeight: "250px" }}>
                      {config.parameters.map(p => {
                        const isChecked = loggerColumns[p.name] !== false;
                        return (
                          <label key={p.name} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.72rem", color: "var(--text-secondary)", cursor: "pointer" }}>
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => setLoggerColumns(prev => ({ ...prev, [p.name]: !isChecked }))}
                              style={{ accentColor: "var(--accent-cyan)", cursor: "pointer" }}
                            />
                            {p.name.replace(/_/g, " ")}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Column: Logs Table */}
                  <div className="glass-card" style={{ padding: "14px", background: "rgba(18, 24, 38, 0.4)", display: "flex", flexDirection: "column", minHeight: "300px", minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
                      <h4 style={{ fontSize: "0.8rem", fontWeight: "700" }}>Logged Packets ({dataHistoryRef.current.length} records)</h4>
                      <span style={{ fontSize: "0.7rem", color: "var(--text-muted)", fontStyle: "italic" }}>Showing last 50 logs</span>
                    </div>
                    <div style={{ flex: 1, overflow: "auto", maxHeight: "350px" }}>
                      <table className="aerospace-table" style={{ fontSize: "0.72rem", whiteSpace: "nowrap" }}>
                        <thead>
                          <tr>
                            <th style={{ padding: "6px 8px" }}>Index</th>
                            <th style={{ padding: "6px 8px" }}>Time (Local)</th>
                            {config.parameters.filter(p => loggerColumns[p.name] !== false).map(p => (
                              <th key={p.name} style={{ padding: "6px 8px" }}>{p.name.toUpperCase()} ({p.unit})</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {dataHistoryRef.current.length > 0 ? (
                            dataHistoryRef.current.slice().reverse().map((pkt, idx) => {
                              const revIndex = dataHistoryRef.current.length - idx;
                              return (
                                <tr key={idx}>
                                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)", color: "var(--accent-cyan)" }}>#{revIndex}</td>
                                  <td style={{ padding: "6px 8px", fontFamily: "var(--font-mono)" }}>{new Date(pkt.timestamp).toLocaleTimeString()}</td>
                                  {config.parameters.filter(p => loggerColumns[p.name] !== false).map(p => {
                                    const val = pkt.values[p.name];
                                    return (
                                      <td key={p.name} style={{ padding: "6px 8px", fontFamily: "var(--font-mono)" }}>
                                        {val !== undefined && val !== null ? (typeof val === 'number' ? val.toFixed(2) : val) : "---"}
                                      </td>
                                    );
                                  })}
                                </tr>
                              );
                            })
                          ) : (
                            <tr>
                              <td colSpan={10} style={{ textAlign: "center", padding: "20px", color: "var(--text-muted)", fontStyle: "italic" }}>
                                No telemetry logs available. Start stream to log data.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 6. SETTINGS VIEW */}
            {activeTab === "settings" && (
              <div className="config-grid-layout animate-fade-in">
                <aside className="glass-card config-card" style={{ height: "fit-content", gridColumn: "span 4" }}>
                  <h2 className="panel-title"><Database size={16} /> Link Configuration</h2>

                  <div className="form-group">
                    <label>Select Telemetry Link</label>
                    <div className="radio-group" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <button
                        className={`radio-btn ${config.connection.type === 'simulator' ? 'active' : ''}`}
                        onClick={() => {
                          const newCfg = { ...config, connection: { ...config.connection, type: "simulator" } };
                          handleSaveConfig(newCfg);
                        }}
                        style={{ justifyContent: "flex-start", width: "100%" }}
                      >
                        <Activity size={12} /> Simulator
                      </button>
                      <button
                        className={`radio-btn ${config.connection.type === 'serial' ? 'active' : ''}`}
                        onClick={() => {
                          const newCfg = { ...config, connection: { ...config.connection, type: "serial" } };
                          handleSaveConfig(newCfg);
                        }}
                        style={{ justifyContent: "flex-start", width: "100%" }}
                      >
                        <Radio size={12} /> Serial (microcontroller link)
                      </button>
                      <button
                        className={`radio-btn ${config.connection.type === 'tcp' ? 'active' : ''}`}
                        onClick={() => {
                          const newCfg = { ...config, connection: { ...config.connection, type: "tcp" } };
                          handleSaveConfig(newCfg);
                        }}
                        style={{ justifyContent: "flex-start", width: "100%" }}
                      >
                        <RefreshCw size={12} /> TCP Socket (network packet host)
                      </button>
                      <button
                        className={`radio-btn ${config.connection.type === 'udp' ? 'active' : ''}`}
                        onClick={() => {
                          const newCfg = { ...config, connection: { ...config.connection, type: "udp" } };
                          handleSaveConfig(newCfg);
                        }}
                        style={{ justifyContent: "flex-start", width: "100%" }}
                      >
                        <RefreshCw size={12} style={{ transform: "rotate(90deg)" }} /> UDP Socket (network packet host)
                      </button>
                      <button
                        className={`radio-btn ${config.connection.type === 'file' ? 'active' : ''}`}
                        onClick={() => {
                          const newCfg = { ...config, connection: { ...config.connection, type: "file" } };
                          handleSaveConfig(newCfg);
                        }}
                        style={{ justifyContent: "flex-start", width: "100%" }}
                      >
                        <FileText size={12} /> Binary File
                      </button>
                    </div>
                  </div>
                </aside>

                <main className="glass-card config-card" style={{ gridColumn: "span 8" }}>
                  <h2 className="panel-title"><Settings size={16} /> Link Specific Parameters</h2>

                  {config.connection.type === "serial" && (
                    <div className="animate-fade-in" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                      <div className="form-group">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <label>COM Port</label>
                          <button
                            onClick={fetchPorts}
                            disabled={isRefreshingPorts}
                            className="btn"
                            style={{ padding: "2px 8px", fontSize: "0.7rem" }}
                            title="Refresh ports"
                          >
                            <RefreshCw size={10} className={isRefreshingPorts ? "animate-spin" : ""} /> Refresh
                          </button>
                        </div>
                        <select
                          className="select-field"
                          value={config.connection.serialPort}
                          onChange={(e) => {
                            const newCfg = { ...config, connection: { ...config.connection, serialPort: e.target.value } };
                            handleSaveConfig(newCfg);
                          }}
                        >
                          {availablePorts.length > 0 ? (
                            availablePorts.map(p => <option key={p} value={p}>{p}</option>)
                          ) : (
                            <>
                              <option value="COM3">COM3 (Offline)</option>
                              <option value="COM4">COM4 (Offline)</option>
                              <option value="COM5">COM5 (Offline)</option>
                            </>
                          )}
                        </select>
                      </div>
                      <div className="form-group">
                        <label>Baud Rate</label>
                        <select
                          className="select-field"
                          value={config.connection.serialBaud}
                          onChange={(e) => {
                            const newCfg = { ...config, connection: { ...config.connection, serialBaud: parseInt(e.target.value) } };
                            handleSaveConfig(newCfg);
                          }}
                        >
                          <option value="4800">4800 bps</option>
                          <option value="9600">9600 bps</option>
                          <option value="19200">19200 bps</option>
                          <option value="38400">38400 bps</option>
                          <option value="57600">57600 bps</option>
                          <option value="115200">115200 bps</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {(config.connection.type === "tcp" || config.connection.type === "udp") && (
                    <div className="animate-fade-in" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                      <div className="form-group">
                        <label>IP Address</label>
                        <input
                          type="text"
                          className="input-field"
                          value={config.connection.networkHost}
                          onChange={(e) => {
                            const newCfg = { ...config, connection: { ...config.connection, networkHost: e.target.value } };
                            setConfig(newCfg);
                          }}
                          onBlur={() => setConfig(latest => { handleSaveConfig(latest); return latest; })}
                        />
                      </div>
                      <div className="form-group">
                        <label>Port</label>
                        <input
                          type="number"
                          className="input-field"
                          value={config.connection.networkPort}
                          onChange={(e) => {
                            const newCfg = { ...config, connection: { ...config.connection, networkPort: parseInt(e.target.value) || 0 } };
                            setConfig(newCfg);
                          }}
                          onBlur={() => setConfig(latest => { handleSaveConfig(latest); return latest; })}
                        />
                      </div>
                    </div>
                  )}

                  {config.connection.type === "file" && (
                    <div className="animate-fade-in" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                      <div className="form-group">
                        <label>Binary File Path</label>
                        <input
                          type="text"
                          className="input-field"
                          value={config.connection.filePath}
                          onChange={(e) => {
                            const newCfg = { ...config, connection: { ...config.connection, filePath: e.target.value } };
                            setConfig(newCfg);
                          }}
                          onBlur={() => setConfig(latest => { handleSaveConfig(latest); return latest; })}
                        />
                      </div>
                    </div>
                  )}

                  {config.connection.type === "simulator" && (
                    <div className="glass-card animate-fade-in" style={{
                      background: "rgba(0, 207, 255, 0.03)",
                      borderColor: "rgba(0, 207, 255, 0.15)",
                      padding: "16px",
                      fontSize: "0.85rem",
                      color: "var(--text-secondary)",
                      display: "flex",
                      gap: "10px"
                    }}>
                      <Info size={18} style={{ color: "var(--accent-cyan)", flexShrink: 0, marginTop: "2px" }} />
                      <span>
                        Atmospheric sounding simulator is active. It generates realistic dry/wet bulb temperature gradients, pressure drop, relative humidity, solar radiation variations, and wind shifts as altitude increases.
                      </span>
                    </div>
                  )}
                </main>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer Status Bar */}
      <footer className="footer-status-bar">
        <div className="footer-status-left">
          <div className="footer-status-indicator">
            <span className={`led-indicator ${status.isCapturing ? (isDataRxActive ? 'led-green' : 'led-orange') : 'led-red'}`} style={{ width: "6px", height: "6px" }} />
            <span style={{ color: status.isCapturing ? (isDataRxActive ? "var(--accent-green)" : "var(--accent-orange)") : "var(--accent-red)" }}>
              {status.isCapturing ? (isDataRxActive ? "RECEIVING LIVE DATA" : "STREAM INACTIVE (NO DATA)") : "STANDBY"}
            </span>
          </div>
          <div>FRAME RATE: {status.isCapturing && isDataRxActive ? "30 FPS" : "0 FPS"}</div>
          <div>PKT SIZE: {frameBytesInfo.total}B</div>
        </div>

        <div className="footer-status-right">
          <div className="footer-progress-container">
            <span>MEMORY: {systemHealth.ram}MB</span>
            <div className="footer-progress-track">
              <div className="footer-progress-fill" style={{ width: `${Math.min((systemHealth.ram / 512) * 100, 100)}%` }} />
            </div>
          </div>
          <div className="footer-progress-container">
            <span>CPU: {systemHealth.cpu}%</span>
            <div className="footer-progress-track">
              <div className="footer-progress-fill" style={{ width: `${systemHealth.cpu}%` }} />
            </div>
          </div>
          <div style={{ color: "var(--accent-cyan)" }}>SYSTEM METRICS: ACTIVE</div>
        </div>
      </footer>
    </div>
  );
}
