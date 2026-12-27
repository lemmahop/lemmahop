{
  description = "Lemmahop Tauri and Any development environment";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { nixpkgs, ... }: {
    devShells = nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" "x86_64-darwin" ] (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
        inherit (pkgs.stdenv.hostPlatform) isLinux;
        common = with pkgs; [
          nodejs pnpm_11 codex cargo rustc rustfmt clippy rust-analyzer cargo-tauri
          pkg-config git gh jq curl poppler-utils yt-dlp ffmpeg whisper-cpp
        ];
      in pkgs.lib.optionalAttrs (!isLinux) {
        # iPad: the compiler and SDK come from Xcode, and Rust from rustup, because the
        # Rust of nixpkgs has no iOS target. Use it with: nix develop .#ios
        ios = pkgs.mkShellNoCC {
          packages = with pkgs; [ nodejs pnpm_11 rustup cargo-tauri cmake xcodegen cocoapods libimobiledevice git ];
          shellHook = ''
            unset SDKROOT NIX_CFLAGS_COMPILE NIX_LDFLAGS CC CXX LD AR
            export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
            export PATH="$(dirname "$(rustup which cargo --toolchain stable)"):/usr/bin:$PATH"
          '';
        };
      } // {
        default = if !isLinux then
          # macOS: Tauri uses the system WebKit and Keychain. Any is not bundled on this platform.
          pkgs.mkShell { packages = common ++ [ pkgs.python3 ]; }
        else
          let
            arm = system == "aarch64-linux";
            anyLab = pkgs.stdenv.mkDerivation rec {
              pname = "any-lab";
              version = "0.7.3";
              src = pkgs.fetchurl {
                url = "https://github.com/anyproto/any/releases/download/v${version}/any-v${version}-linux-${if arm then "arm64" else "x86_64"}.tar.gz";
                sha256 = if arm then
                  "1a3aa81a4acb59ffa6a87cf87660326b08fee5ecda01bf159a536c2f3b143caa"
                else
                  "8c7b37957741ea084ed1d56a640607d9c19752403ef3abdea71cf4dc19daad80";
              };
              sourceRoot = ".";
              nativeBuildInputs = [ pkgs.autoPatchelfHook ];
              dontStrip = true;
              installPhase = ''
                install -Dm755 any "$out/bin/any"
                install -Dm644 LICENSE "$out/share/licenses/any/LICENSE"
              '';
            };
          in pkgs.mkShell {
            packages = common ++ (with pkgs; [
              xdg-utils gnome-keyring dbus anyLab zenity pulseaudio
              (python3.withPackages (ps: [ ps.playwright ])) chromium
            ]);
            buildInputs = with pkgs; [
              dbus glib gtk3 webkitgtk_4_1 libsoup_3 librsvg openssl
              libayatana-appindicator glib-networking gsettings-desktop-schemas
            ];
            LEMMAHOP_ANY_BIN = "${anyLab}/bin/any";
            GIO_EXTRA_MODULES = "${pkgs.glib-networking}/lib/gio/modules";
            shellHook = ''
              # Any loads libffi dynamically, including when extracted by Lemmahop.
              export LD_LIBRARY_PATH="${pkgs.lib.makeLibraryPath [ pkgs.libffi ]}''${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
              export XDG_DATA_DIRS="${pkgs.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgs.gsettings-desktop-schemas.name}:${pkgs.gtk3}/share/gsettings-schemas/${pkgs.gtk3.name}:$XDG_DATA_DIRS"
            '';
          };
      });
  };
}
