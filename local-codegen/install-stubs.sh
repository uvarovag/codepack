#!/bin/bash
# Makes the internal-library stand-ins in ~/.m2 publish the same OpenAPI as the stand:
#  - real `utils` and `starter-api` built from the local cs-odata-adapter-ext
#    ($skip/$top/... parameters, x-meta on DTO fields);
#  - response envelope classes (AppMessage, MessageObj, ResultObj) with schema annotations.
# Idempotent. The first run keeps every jar/pom it changes as <file>.orig next to it.
#
# Usage: install-stubs.sh [workspace]      (default workspace: ~/Desktop/cssupportchat)
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
WORKSPACE="${1:-$HOME/Desktop/cssupportchat}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21}"
M2="$HOME/.m2/repository"
ADAPTER_VERSION=2.0.0-SNAPSHOT
BOOT_VERSION=4.1.3
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "build utils + starter-api from $WORKSPACE/cs-odata-adapter-ext"
rsync -a --exclude target --exclude .git "$WORKSPACE/cs-odata-adapter-ext/" "$WORK/adapter/"
(cd "$WORK/adapter" && mvn -q -pl utils,starter-api -DskipTests -Dcheckstyle.skip -Djacoco.skip package)

echo "compile envelope stand-ins"
ANNOTATIONS="$(find "$M2/io/swagger/core/v3/swagger-annotations-jakarta" -name '*.jar' | sort | tail -1)"
VALIDATION="$(find "$M2/jakarta/validation/jakarta.validation-api" -name '*.jar' | sort | tail -1)"
mkdir -p "$WORK/envelope"
find "$HERE/stubs-src" -name '*.java' -print0 |
    xargs -0 "$JAVA_HOME/bin/javac" --release 21 -cp "$ANNOTATIONS:$VALIDATION" -d "$WORK/envelope"

keep_original() { [ -e "$1.orig" ] || cp "$1" "$1.orig"; }

# The stand-in jars are one bundle of classes under several artifact names: patch each copy.
for jar in \
    "$M2/ru/sber/cs/core/cs-core-rest-response/2.0.1-SNAPSHOT/cs-core-rest-response-2.0.1-SNAPSHOT.jar" \
    "$M2/ru/sber/cs/supplier/portal/communication/communication-ext/1.1.1-SNAPSHOT/communication-ext-1.1.1-SNAPSHOT.jar" \
    "$M2/ru/sber/cs/core/odata/adapter/jpa/$ADAPTER_VERSION/jpa-$ADAPTER_VERSION.jar"; do
    [ -e "$jar" ] || { echo "skip (absent): $jar"; continue; }
    keep_original "$jar"
    "$JAVA_HOME/bin/jar" uf "$jar" -C "$WORK/envelope" . -C "$WORK/adapter/utils/target/classes" .
    echo "patched $jar"
done

STARTER_DIR="$M2/ru/sber/cs/core/odata/adapter/starter-api/$ADAPTER_VERSION"
keep_original "$STARTER_DIR/starter-api-$ADAPTER_VERSION.jar"
keep_original "$STARTER_DIR/starter-api-$ADAPTER_VERSION.pom"
cp "$WORK/adapter/starter-api/target/starter-api-$ADAPTER_VERSION.jar" "$STARTER_DIR/"
cat > "$STARTER_DIR/starter-api-$ADAPTER_VERSION.pom" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>ru.sber.cs.core.odata.adapter</groupId>
  <artifactId>starter-api</artifactId>
  <version>$ADAPTER_VERSION</version>
  <packaging>jar</packaging>
  <dependencies>
    <dependency>
      <groupId>org.springframework.boot</groupId>
      <artifactId>spring-boot-starter-aspectj</artifactId>
      <version>$BOOT_VERSION</version>
    </dependency>
  </dependencies>
</project>
EOF
echo "installed real starter-api $ADAPTER_VERSION"
