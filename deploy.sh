#!/bin/bash
set -e

# =============================================================================
# Deployment Script for Telegram Games Price Bot
# =============================================================================

# Configuration - adjust these values
PI_USER="kr1x"
PI_HOST="gimli.local"  # e.g., "192.168.1.100" or "raspberrypi.local"
PI_PATH="~/dev/telegram-games-bot"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# =============================================================================
# Functions
# =============================================================================

print_step() {
    echo -e "${GREEN}==>${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}Warning:${NC} $1"
}

print_error() {
    echo -e "${RED}Error:${NC} $1"
}

check_config() {
    if [[ -z "$PI_HOST" ]]; then
        print_error "PI_HOST is not configured!"
        echo "Edit this script and set PI_HOST to your Raspberry Pi's IP or hostname."
        exit 1
    fi
}

# =============================================================================
# Main Script
# =============================================================================

echo ""
echo "=========================================="
echo "  Telegram Games Bot - Deployment"
echo "=========================================="
echo ""

check_config

# Parse arguments
while [[ "$#" -gt 0 ]]; do
    case $1 in
        --host) PI_HOST="$2"; shift ;;
        -h|--help)
            echo "Usage: ./deploy.sh [options]"
            echo ""
            echo "Options:"
            echo "  --host <ip>      Raspberry Pi IP/hostname"
            echo "  -h, --help       Show this help"
            exit 0
            ;;
        *) print_error "Unknown parameter: $1"; exit 1 ;;
    esac
    shift
done

echo "Target: ${PI_USER}@${PI_HOST}:${PI_PATH}"
echo ""

# Step 1: Sync files to Pi
print_step "Syncing files to Raspberry Pi..."

rsync -avz --delete \
    --exclude 'node_modules' \
    --exclude 'dist' \
    --exclude 'data' \
    --exclude '.env' \
    --exclude 'games.db' \
    --exclude 'games.db-wal' \
    --exclude 'games.db-shm' \
    --exclude '.git' \
    --exclude '.claude' \
    ./ "${PI_USER}@${PI_HOST}:${PI_PATH}/"

echo ""

# Step 2: Build and restart via Docker Compose
print_step "Building and restarting Docker container..."

ssh "${PI_USER}@${PI_HOST}" "cd ${PI_PATH} && docker compose up -d --build"

echo ""

# Step 3: Show status
print_step "Deployment complete! Current status:"
echo ""
ssh "${PI_USER}@${PI_HOST}" "cd ${PI_PATH} && docker compose ps"

echo ""
echo -e "${GREEN}Done!${NC} View logs with: ssh ${PI_USER}@${PI_HOST} 'cd ${PI_PATH} && docker compose logs -f'"
echo ""
