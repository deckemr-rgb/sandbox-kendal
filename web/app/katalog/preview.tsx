"use client";

import { useEffect, useRef } from "react";
import type { BuildingTemplate, Dimensions } from "./catalogue";

type Vec3 = [number, number, number];

export function StockPreview({template, dimensions}: {template: BuildingTemplate; dimensions: Dimensions}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const {width, height} = canvas;
    const size = Math.min(width * .72 / (dimensions.length + dimensions.width),
      height * .65 / ((dimensions.length + dimensions.width) * .45 + dimensions.height));
    const originX = width / 2;
    const originY = height * .56 + size * dimensions.height * .40;
    const projection = ([x, y, z]: Vec3) => [originX + (x + y) * .866 * size, originY + (-x + y) * .49 * size - z * size];
    function draw(points: Vec3[], fill: string, stroke?: string, shade?: string) {
      if (!ctx) return;
      ctx.beginPath();
      points.forEach((v, index) => {
        const [x, y] = projection(v);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (shade) {ctx.fillStyle = shade; ctx.fill();}
      if (stroke) {ctx.strokeStyle = stroke; ctx.stroke();}
    }
    ctx.clearRect(0, 0, width, height);
    const lx = dimensions.length * .59;
    const ly = dimensions.width * .63;
    draw([[-lx, -ly, 0], [lx, -ly, 0], [lx, ly, 0], [-lx, ly, 0]], "#dde6d5", "#c0d0bc");
    const boxes = template.parts.map(part => ({part,
      x1: part.xMin * dimensions.length, x2: part.xMax * dimensions.length,
      y1: -part.yMax * dimensions.width, y2: -part.yMin * dimensions.width,
      z1: part.base * dimensions.height, z2: part.top * dimensions.height,
    }));
    const faces = boxes.flatMap(({part, x1, x2, y1, y2, z1, z2}) => {
      const top: Vec3[] = [[x1, y1, z2], [x2, y1, z2], [x2, y2, z2], [x1, y2, z2]];
      const front: Vec3[] = [[x1, y2, z1], [x2, y2, z1], top[2], top[3]];
      const side: Vec3[] = [[x1, y1, z1], [x1, y2, z1], top[3], top[0]];
      return [{points: front, shade: "#452b191e"}, {points: side, shade: "#132a3b42"}, {points: top, shade: "#ffffff13"}]
        .map(face => ({...face, color: part.color,
          distance: face.points.reduce((total, [x, y, z]) => total - x + y + z * .9, 0) / face.points.length}));
    });
    ctx.lineWidth = 1.1;
    faces.sort((a, b) => a.distance - b.distance).forEach(face => draw(face.points, face.color, "#42534644", face.shade));
  }, [template, dimensions.length, dimensions.width, dimensions.height]);

  return <canvas ref={ref} width={452} height={220} role="img" aria-label={`Pratinjau isometrik ${template.title}`} />;
}
