#!/bin/bash
set -e

# =============================================================================
# Deployment Script for Telegram Games Price Bot
# =============================================================================

# Configuration - adjust these values
PI_USER="cschuhbaum"
PI_HOST="pi.local"  # e.g., "192.168.1.100" or "raspberrypi.local"
PI_PATH="~/telegram-games-bot"
PM2_APP_NAME="games-bot"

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
SKIP_BUILD=false
SKIP_INSTALL=false

while [[ "$#" -gt 0 ]]; do
    case $1 in
        --skip-build) SKIP_BUILD=true ;;
        --skip-install) SKIP_INSTALL=true ;;
        --host) PI_HOST="$2"; shift ;;
        -h|--help)
            echo "Usage: ./deploy.sh [options]"
            echo ""
            echo "Options:"
            echo "  --host <ip>      Raspberry Pi IP/hostname"
            echo "  --skip-build     Skip npm run build on Pi"
            echo "  --skip-install   Skip npm install on Pi"
            echo "  -h, --help       Show this help"
            exit 0
            ;;
        *) print_error "Unknown parameter: $1"; exit 1 ;;
    esac
    shift
done

echo "Target: ${PI_USER}@${PI_HOST}:${PI_PATH}"
echo ""

# Step 1: Build locally
if [[ "$SKIP_BUILD" == false ]]; then
    print_step "Building locally..."
    npm run build
    echo ""
fi

# Step 2: Sync files (including dist)
print_step "Syncing files to Raspberry Pi..."

rsync -avz --delete \
    --exclude 'node_modules' \
    --exclude '.env' \
    --exclude 'games.db' \
    --exclude 'games.db-wal' \
    --exclude 'games.db-shm' \
    --exclude '.git' \
    --exclude '.claude' \
    ./ "${PI_USER}@${PI_HOST}:${PI_PATH}/"

echo ""

# SSH command prefix to load nvm
SSH_CMD="source ~/.nvm/nvm.sh && cd ${PI_PATH}"

# Step 3: Install dependencies (if not skipped)
if [[ "$SKIP_INSTALL" == false ]]; then
    print_step "Installing dependencies on Raspberry Pi..."
    ssh "${PI_USER}@${PI_HOST}" "${SSH_CMD} && npm install --production"
    echo ""
fi

# Step 4: Restart PM2
print_step "Restarting PM2 process..."

# Check if PM2 process exists, create or restart accordingly
ssh "${PI_USER}@${PI_HOST}" "${SSH_CMD} && (pm2 describe ${PM2_APP_NAME} > /dev/null 2>&1 && pm2 restart ${PM2_APP_NAME}) || pm2 start dist/index.js --name ${PM2_APP_NAME}"

echo ""

# Step 5: Show status
print_step "Deployment complete! Current status:"
echo ""
ssh "${PI_USER}@${PI_HOST}" "source ~/.nvm/nvm.sh && pm2 status ${PM2_APP_NAME}"

echo ""
echo -e "${GREEN}Done!${NC} View logs with: ssh ${PI_USER}@${PI_HOST} 'pm2 logs ${PM2_APP_NAME}'"
echo ""
