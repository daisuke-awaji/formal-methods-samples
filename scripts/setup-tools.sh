#!/usr/bin/env bash
# Installs formal-methods toolchain into $FMTOOLS (default /tmp/fmtools). Idempotent. No root needed.
set -euo pipefail
FMTOOLS="${FMTOOLS:-/tmp/fmtools}"
mkdir -p "$FMTOOLS/bin"
cd "$FMTOOLS"
ARCH="$(uname -m)"
case "$ARCH" in aarch64|arm64) JARCH=aarch64; ZARCH=arm64-glibc-2.34; DARCH=arm64;; x86_64) JARCH=x64; ZARCH=x64-glibc-2.39; DARCH=x64;; *) echo "unsupported arch $ARCH"; exit 1;; esac

JDK_FEATURE=21
TLA_VERSION=v1.8.0
ALLOY_VERSION=v6.2.0
Z3_VERSION=4.15.4
DOTNET_CHANNEL=8.0
DAFNY_VERSION=4.11.0

if [ ! -x "$FMTOOLS/jdk/bin/java" ]; then
  curl -fsSL -o jdk.tar.gz "https://api.adoptium.net/v3/binary/latest/${JDK_FEATURE}/ga/linux/${JARCH}/jdk/hotspot/normal/eclipse"
  mkdir -p jdk && tar -xzf jdk.tar.gz -C jdk --strip-components=1 && rm jdk.tar.gz
fi
[ -f tla2tools.jar ] || curl -fsSL -o tla2tools.jar "https://github.com/tlaplus/tlaplus/releases/download/${TLA_VERSION}/tla2tools.jar"
[ -f alloy.jar ] || curl -fsSL -o alloy.jar "https://github.com/AlloyTools/org.alloytools.alloy/releases/download/${ALLOY_VERSION}/org.alloytools.alloy.dist.jar"

if [ ! -x "$FMTOOLS/z3/bin/z3" ]; then
  curl -fsSL -o z3.zip "https://github.com/Z3Prover/z3/releases/download/z3-${Z3_VERSION}/z3-${Z3_VERSION}-${ZARCH}.zip"
  python3 -c "import zipfile;zipfile.ZipFile('z3.zip').extractall('z3tmp')"
  rm -rf z3 && mv z3tmp/* z3 && rm -rf z3tmp z3.zip && chmod +x z3/bin/z3
fi

if [ ! -x "$FMTOOLS/dotnet/dotnet" ]; then
  curl -fsSL -o dotnet-install.sh https://dot.net/v1/dotnet-install.sh
  bash dotnet-install.sh --channel "$DOTNET_CHANNEL" --install-dir "$FMTOOLS/dotnet" >/dev/null
fi
export DOTNET_ROOT="$FMTOOLS/dotnet" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1 PATH="$FMTOOLS/dotnet:$PATH"
[ -x "$FMTOOLS/dotnet-tools/dafny" ] || dotnet tool install dafny --version "$DAFNY_VERSION" --tool-path "$FMTOOLS/dotnet-tools" >/dev/null

if [ ! -d "$FMTOOLS/py/z3" ]; then
  pip3 install -q --target "$FMTOOLS/py" "z3-solver==${Z3_VERSION}.0" hypothesis pytest
fi

cat > "$FMTOOLS/env.sh" <<ENV
export FMTOOLS="$FMTOOLS"
export JAVA_HOME="$FMTOOLS/jdk"
export DOTNET_ROOT="$FMTOOLS/dotnet" DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
export PYTHONPATH="$FMTOOLS/py\${PYTHONPATH:+:\$PYTHONPATH}"
export PATH="$FMTOOLS/py/bin:$FMTOOLS/dotnet-tools:$FMTOOLS/dotnet:$FMTOOLS/z3/bin:$FMTOOLS/jdk/bin:\$PATH"
export TLA2TOOLS="$FMTOOLS/tla2tools.jar" ALLOY_JAR="$FMTOOLS/alloy.jar"
ENV
echo "OK: source $FMTOOLS/env.sh"
