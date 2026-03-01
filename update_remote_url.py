import paramiko

hostname = "195.43.142.246"
username = "root"
password = "vsigAP5Ns7"

def update_remote_app():
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(hostname, username=username, password=password)
    
    # 1. Update .env with the correct URL
    new_url = "https://195-43-142-246.sslip.io/kanban"
    sed_cmd = f"sed -i 's|MINI_APP_URL=.*|MINI_APP_URL=\"{new_url}\"|' /root/tg-task/backend/.env"
    client.exec_command(sed_cmd)
    
    # 2. Update Nginx to handle /kanban
    nginx_conf = """
    location /kanban {
        proxy_pass http://127.0.0.1:3001/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    """
    # We'll inject this into /etc/nginx/sites-available/gq-logistics
    # Just before the closing brace of the first server block
    
    # Let's read the file first
    stdin, stdout, stderr = client.exec_command("cat /etc/nginx/sites-available/gq-logistics")
    content = stdout.read().decode('utf-8')
    
    if "location /kanban" not in content:
        # Insert before the last closing brace of the first server block
        parts = content.split("}")
        # Reconstruct with our new location
        new_content = parts[0] + nginx_conf + "}" + "}".join(parts[1:])
        
        # Write back (need to escape quotes or use a temp file)
        with open("temp_nginx.conf", "w") as f:
            f.write(new_content)
        
        sftp = client.open_sftp()
        sftp.put("temp_nginx.conf", "/tmp/gq-logistics")
        sftp.close()
        
        client.exec_command("mv /tmp/gq-logistics /etc/nginx/sites-available/gq-logistics")
        client.exec_command("nginx -t && systemctl reload nginx")
    
    # 3. Restart the app
    client.exec_command("pm2 restart tg-task")
    
    client.close()
    print("Remote environment and Nginx updated.")

if __name__ == "__main__":
    update_remote_app()
