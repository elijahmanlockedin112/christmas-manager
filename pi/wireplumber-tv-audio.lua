-- North Pole: the TV (HDMI) is the only speaker. When the TV is switched off and on, HDMI
-- audio unplugs and comes back under a new name, and WirePlumber 0.4 fell back to the Pi's
-- headphone jack and stayed there (no sound on the TV). With the jack off, HDMI is the only
-- choice. Installed to ~/.config/wireplumber/main.lua.d/ by setup.sh.
table.insert(alsa_monitor.rules, {
  matches = { { { "device.name", "equals", "alsa_card.platform-bcm2835_audio" } } },
  apply_properties = { ["device.disabled"] = true },
})
