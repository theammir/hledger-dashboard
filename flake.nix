{
  description = "hledger-dashboard development environment";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs =
    {
      self,
      nixpkgs,
      flake-utils,
      ...
    }:
    flake-utils.lib.eachDefaultSystem (
      system:
      let
        pkgs = nixpkgs.legacyPackages.${system};
      in
      {
        # Runtime binaries the backend shells out to (hledger, pricehist, git)
        # plus the JS toolchain. JS libraries, including hledger-lsp, are
        # pinned in pnpm-lock.yaml instead, so the project also works without Nix.
        devShells.default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_24
            pnpm
            hledger
            pricehist
            lefthook
            git
          ];
        };

        # Measurements for task 5 (the Makefile and perf/): the default shell plus
        # the load generator. A separate shell, so CI and the default shell never
        # download k6.
        devShells.perf = pkgs.mkShell {
          inputsFrom = [ self.devShells.${system}.default ];
          packages = with pkgs; [
            k6
            gnumake
          ];
        };

        # What the Docker image runs (ADR 0030, amended by ADR 0032): Node and the
        # binaries the server shells out to. The Dockerfile builds this in a Nix stage
        # and copies its closure, so the image runs the same versions as the dev shell.
        packages.runtime-tools = pkgs.buildEnv {
          name = "hledger-dashboard-runtime-tools";
          paths = with pkgs; [
            nodejs_24
            hledger
            pricehist
            git
          ];
        };
      }
    );
}
