import os
import urllib.request
import xml.etree.ElementTree as ET
import re
import html
from flask import Flask, jsonify, render_template, send_from_directory

app = Flask(__name__)
FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"

def strip_html(html_str):
    if not html_str:
        return ""
    # Basic HTML tag stripping with spacing conservation
    s = html_str
    s = re.sub(r'</?(p|div|h1|h2|h3|h4|h5|h6|li|tr)[^>]*>', '\n', s)
    s = re.sub(r'</?(br|hr)[^>]*>', '\n', s)
    s = re.sub(r'<[^>]+>', '', s)
    s = html.unescape(s)
    # Filter empty lines
    lines = [line.strip() for line in s.split('\n')]
    lines = [line for line in lines if line]
    return '\n'.join(lines)

def parse_entry_content(content_html, entry_id):
    updates = []
    if not content_html:
        return updates
        
    # Check if there are h3 tags
    if not re.search(r'<h3[^>]*>', content_html, re.IGNORECASE):
        plain_text = strip_html(content_html)
        updates.append({
            'id': f"{entry_id}_0",
            'type': 'Update',
            'html': content_html,
            'text': plain_text
        })
        return updates

    # Split by h3 tags
    pattern = re.compile(r'<h3[^>]*>(.*?)</h3>(.*?)(?=<h3[^>]*>|$)', re.DOTALL | re.IGNORECASE)
    matches = pattern.findall(content_html)
    
    for idx, (type_text, body_html) in enumerate(matches):
        update_type = type_text.strip()
        body_html = body_html.strip()
        plain_text = strip_html(body_html)
        
        updates.append({
            'id': f"{entry_id}_{idx}",
            'type': update_type,
            'html': body_html,
            'text': plain_text
        })
    
    return updates

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/releases')
def get_releases():
    req = urllib.request.Request(FEED_URL, headers={'User-Agent': 'Mozilla/5.0'})
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            xml_data = response.read()
    except Exception as e:
        return jsonify({'error': f"Failed to fetch BigQuery release notes: {str(e)}"}), 500

    ns = {'atom': 'http://www.w3.org/2005/Atom'}
    
    try:
        root = ET.fromstring(xml_data)
    except Exception as e:
        return jsonify({'error': f"Failed to parse release notes XML: {str(e)}"}), 500

    entries = []
    for entry in root.findall('atom:entry', ns):
        title_el = entry.find('atom:title', ns)
        date_str = title_el.text if title_el is not None else "Unknown Date"
        
        id_el = entry.find('atom:id', ns)
        # Handle cases where ID has a hash
        entry_id = "entry"
        if id_el is not None and id_el.text:
            entry_id = id_el.text.split('#')[-1] if '#' in id_el.text else id_el.text.split(':')[-1]
            entry_id = re.sub(r'[^a-zA-Z0-9_]', '_', entry_id)

        updated_el = entry.find('atom:updated', ns)
        updated_val = updated_el.text if updated_el is not None else ""
        
        link_el = entry.find("atom:link[@rel='alternate']", ns)
        if link_el is None:
            link_el = entry.find("atom:link", ns)
        link_href = link_el.attrib.get('href', '') if link_el is not None else ''

        content_el = entry.find('atom:content', ns)
        content_html = content_el.text if content_el is not None else ""
        
        updates = parse_entry_content(content_html, entry_id)
        
        entries.append({
            'date': date_str,
            'id': entry_id,
            'updated': updated_val,
            'link': link_href,
            'updates': updates
        })

    return jsonify({
        'title': 'BigQuery Release Notes',
        'feed_url': FEED_URL,
        'entries': entries
    })

if __name__ == '__main__':
    # Run on port 5000 by default
    app.run(debug=True, host='127.0.0.1', port=5000)
