"""Derive display geometry from a recording independently of its measured totals."""

import math
from datetime import datetime
from itertools import pairwise

from knut_vandrar_backend.maps.geometry import distance
from knut_vandrar_backend.tracks.gpx import NS, parse_gpx, recording_time


def optimise_recording(raw: bytes, cutoff: datetime | None) -> list[list[list[float]]]:
    root, _ = parse_gpx(raw)
    lines = []
    for segment in root.findall(f".//{NS}trkseg"):
        samples = []
        for node in segment.findall(NS + "trkpt"):
            time = recording_time(node)
            if cutoff and (time is None or time > cutoff):
                continue
            point = [float(node.attrib["lon"]), float(node.attrib["lat"])]
            elevation = node.findtext(NS + "ele")
            if elevation:
                height = float(elevation)
                if math.isfinite(height):
                    point.append(height)
            samples.append((time, point))
        # Collapse a bounded cluster only when the device stayed there for at least ten minutes.
        moving = []
        index = 0
        while index < len(samples):
            start_time, anchor = samples[index]
            last = index
            if start_time:
                while last + 1 < len(samples) and distance(anchor, samples[last + 1][1]) <= 20:
                    last += 1
            end_time = samples[last][0]
            if start_time and end_time and (end_time - start_time).total_seconds() >= 600:
                moving.append(samples[index])
                if last == len(samples) - 1:
                    moving.append(samples[last])
            else:
                moving.extend(samples[index : last + 1])
            index = last + 1
        samples = moving
        line: list[list[float]] = []
        for index, (time, point) in enumerate(samples):
            if line and distance(line[-1], point) < 5 and index != len(samples) - 1:
                continue
            if 0 < index < len(samples) - 1 and time:
                before, a = samples[index - 1]
                after, b = samples[index + 1]
                if (
                    before
                    and after
                    and before < time < after
                    and distance(a, b) <= 15
                    and distance(a, point) > 6 * (time - before).total_seconds()
                    and distance(point, b) > 6 * (after - time).total_seconds()
                ):
                    continue
            if not line or point[:2] != line[-1][:2]:
                line.append(point)
        if len(line) >= 2:
            lines.append(line)
    return lines


def visual_connections(lines: list[list[list[float]]]) -> list[list[list[float]]]:
    return [
        [left[-1], right[0]]
        for left, right in pairwise(lines)
        if 0 < distance(left[-1], right[0]) <= 250
    ]
