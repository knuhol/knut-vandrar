"""Derive display geometry from a recording independently of its measured totals."""

import math
from datetime import datetime
from itertools import pairwise
from xml.etree.ElementTree import Element

from knut_vandrar_backend.maps.geometry import RouteCoordinate, TrackSegment, distance
from knut_vandrar_backend.tracks.gpx import NS, parse_gpx, recording_time

STATIONARY_RADIUS_METRES = 20
STATIONARY_SECONDS = 600
MINIMUM_SPACING_METRES = 5
SPIKE_RETURN_METRES = 15
SPIKE_METRES_PER_SECOND = 6
MAXIMUM_CONNECTION_METRES = 250

type Sample = tuple[datetime | None, RouteCoordinate]


def optimise_recording(raw: bytes, cutoff: datetime | None) -> list[TrackSegment]:
    """Simplify each segment separately. A cutoff also excludes samples with no known time."""
    root, _ = parse_gpx(raw)
    lines = []
    for segment in root.findall(f".//{NS}trkseg"):
        samples = _segment_samples(segment, cutoff)
        moving = _collapse_stops(samples)
        line = _display_line(moving)
        if len(line) >= 2:
            lines.append(line)

    return lines


def visual_connections(lines: list[TrackSegment]) -> list[TrackSegment]:
    connections = []
    for left, right in pairwise(lines):
        departure, arrival = left[-1], right[0]
        gap_metres = distance(departure, arrival)
        if 0 < gap_metres <= MAXIMUM_CONNECTION_METRES:
            connections.append([departure, arrival])

    return connections


def _segment_samples(segment: Element, cutoff: datetime | None) -> list[Sample]:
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

    return samples


def _collapse_stops(samples: list[Sample]) -> list[Sample]:
    """Measure from a fixed anchor. Keep the final point even when the segment ends at a stop."""
    moving = []
    start = 0
    while start < len(samples):
        start_time, anchor = samples[start]
        last = start
        if start_time:
            while last + 1 < len(samples):
                _, candidate = samples[last + 1]
                within_stop = distance(anchor, candidate) <= STATIONARY_RADIUS_METRES
                if not within_stop:
                    break
                last += 1

        end_time, _ = samples[last]
        if (
            start_time
            and end_time
            and (end_time - start_time).total_seconds() >= STATIONARY_SECONDS
        ):
            moving.append(samples[start])
            if last == len(samples) - 1:
                moving.append(samples[last])
        else:
            moving.extend(samples[start : last + 1])
        start = last + 1

    return moving


def _display_line(samples: list[Sample]) -> TrackSegment:
    line: TrackSegment = []
    last = len(samples) - 1
    for index, sample in enumerate(samples):
        _, point = sample
        if line and distance(line[-1], point) < MINIMUM_SPACING_METRES and index != last:
            continue
        if 0 < index < last and _is_spike(samples[index - 1], sample, samples[index + 1]):
            continue
        if not line or point[:2] != line[-1][:2]:
            line.append(point)

    return line


def _is_spike(previous: Sample, current: Sample, following: Sample) -> bool:
    """Drop a fast excursion only if both legs are fast and the recording returns nearby."""
    before, origin = previous
    time, point = current
    after, destination = following
    if not before or not time or not after or not before < time < after:
        return False
    returns_nearby = distance(origin, destination) <= SPIKE_RETURN_METRES
    if not returns_nearby:
        return False

    outward_limit = SPIKE_METRES_PER_SECOND * (time - before).total_seconds()
    return_limit = SPIKE_METRES_PER_SECOND * (after - time).total_seconds()

    return distance(origin, point) > outward_limit and distance(point, destination) > return_limit
