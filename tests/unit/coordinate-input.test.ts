import { describe, expect, it } from "vitest";
import {
  NO_COORDINATES_MESSAGE,
  SHORT_LINK_MESSAGE,
  readCoordinateInput,
} from "../../apps/web/app/_components/coordinate-input";

function point(latitude: number, longitude: number) {
  return { kind: "coordinates", coordinates: { latitude, longitude } };
}

describe("readCoordinateInput", () => {
  it.each([
    ["40.7484, -73.9857", point(40.7484, -73.9857)],
    ["40.7484,-73.9857", point(40.7484, -73.9857)],
    ["  40.7484 -73.9857  ", point(40.7484, -73.9857)],
    ["+40.7484, -73.9857", point(40.7484, -73.9857)],
  ])("reads typed coordinates %j", (text, expected) => {
    expect(readCoordinateInput(text)).toEqual(expected);
  });

  it.each([
    [
      "a Google place link, preferring the place's pin over the view position",
      "https://www.google.com/maps/place/Empire+State+Building/@40.7484405,-73.9882393,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d40.7484405!4d-73.9856644",
      point(40.7484405, -73.9856644),
    ],
    ["a Google view link", "https://www.google.com/maps/@40.7484,-73.9857,17z", point(40.7484, -73.9857)],
    ["a Google search link", "https://www.google.com/maps/search/?api=1&query=40.7484,-73.9857", point(40.7484, -73.9857)],
    ["a Google q link on maps.google.com", "https://maps.google.com/?q=40.7484,-73.9857", point(40.7484, -73.9857)],
    ["an Apple Maps link", "https://maps.apple.com/?ll=40.7484,-73.9857&q=Empire", point(40.7484, -73.9857)],
    ["an Apple Maps place link", "https://maps.apple.com/place?coordinate=40.7484,-73.9857", point(40.7484, -73.9857)],
    ["an OpenStreetMap view link", "https://www.openstreetmap.org/#map=17/40.74844/-73.98566", point(40.74844, -73.98566)],
    [
      "an OpenStreetMap marker link, preferring the marker",
      "https://www.openstreetmap.org/?mlat=40.7484&mlon=-73.9857#map=12/40.70/-74.00",
      point(40.7484, -73.9857),
    ],
    ["a geo: link", "geo:40.7484,-73.9857;u=35", point(40.7484, -73.9857)],
    ["a link with whole numbers", "https://maps.apple.com/?ll=41,-74", point(41, -74)],
  ])("reads %s", (_name, text, expected) => {
    expect(readCoordinateInput(text)).toEqual(expected);
  });

  it.each([
    ["89.5, 10.1", "Latitude must be between -85.05 and 85.05."],
    ["https://www.google.com/maps/@89.5,10.1,5z", "Latitude must be between -85.05 and 85.05."],
    ["https://maps.app.goo.gl/abc123", SHORT_LINK_MESSAGE],
    ["https://goo.gl/maps/abc123", SHORT_LINK_MESSAGE],
    ["https://example.com/page", NO_COORDINATES_MESSAGE],
    ["https://www.google.com/maps/place/Empire+State+Building", NO_COORDINATES_MESSAGE],
    ["https://maps.apple.com/?q=Empire+State+Building", NO_COORDINATES_MESSAGE],
    ["https://www.google.com/search?q=40.7484,-73.9857", NO_COORDINATES_MESSAGE],
    ["geo:somewhere", NO_COORDINATES_MESSAGE],
    ["https://", NO_COORDINATES_MESSAGE],
  ])("refuses %j with a message", (text, message) => {
    expect(readCoordinateInput(text)).toEqual({ kind: "invalid", message });
  });

  it.each(["71 09 park", "71 09", "40, -74", "350 5th Ave", "Empire State Building", "", "40.7484"])(
    "leaves %j to the address lookup",
    (text) => {
      expect(readCoordinateInput(text)).toBeNull();
    }
  );
});
